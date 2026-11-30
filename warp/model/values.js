/*
 * Warp Lab：値の扱い：確定した文字の整え方（clean）・入力の種類（TYPES）と合わない値（cellIssue）・入力の直し方（normalizeValue）・TSV と CSV。表の状態は使わない。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { NA, isEmpty, isNA, isNumeric, normalizeText, textFixes } from "../../shared/long.js";

export const hasData = (r) => Object.keys(r).some((k) => !isEmpty(r[k])); // 何か入っている行
// 確定した文字を整える：前後の空白と制御文字を取り除き、表記を正規化する（../shared/long.js の TEXT_RULES）。欠測の印はそのまま
export const CTL = /[\u0000-\u001f\u007f]/g;
export const clean = (v) => isNA(v) ? v : normalizeText(String(v ?? "").replace(CTL, "").trim());
// clean で直した内容を知らせる文（直していなければ ""）。vs は直す前の値
export function fixMsg(vs) {
  const labels = new Set();
  for (const v of vs) {
    if (typeof v !== "string" || isNA(v)) continue;
    const s = v.replace(CTL, "");
    if (s.trim() !== s) labels.add("前後の空白");
    for (const l of textFixes(s)) labels.add(l);
  }
  return labels.size ? `表記を整えました（${[...labels].join("・")}）` : "";
}

/* 入力の種類：数値（number）・文字列（text）・選択肢（choice。候補は options）・日付（date）・日時（datetime）。
 * 項目と行属性がそれぞれ持つ。省略時は項目が数値、行属性が文字列。合わない値は警告を出すだけで、入力は止めない。
 * 日付と日時は ISO 形式（2026-04-01 ／ 2026-04-01T09:30）で持つ */
export const TYPES = { number: { badge: "123", name: "数値" }, text: { badge: "Aa", name: "文字列" }, choice: { badge: "▾", name: "選択肢" },
                date: { badge: "日付", name: "日付" }, datetime: { badge: "日時", name: "日時" } };
export const isAttrCol = (col) => "side" in col;
export const srcOf = (col) => col.item || col; // 表の列 → 入力の種類を持つもの（項目か行属性）
export const colType = (col) => { const s = srcOf(col); return TYPES[s.type] ? s.type : isAttrCol(s) ? "text" : "number"; };
export const colOptions = (col) => srcOf(col).options || [];
export const isDateType = (t) => t === "date" || t === "datetime";
export const pad2 = (n) => String(n).padStart(2, "0");
export function validDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(+m[1], m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === m[2] - 1 && d.getDate() === +m[3];
}
export function validDateTime(v) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  return !!m && validDate(m[1]) && +m[2] < 24 && +m[3] < 60 && (m[4] == null || +m[4] < 60);
}
export function cellIssue(col, v) {
  if (isEmpty(v)) return null;
  if (isNA(v)) return isAttrCol(col) ? "行属性に NA（欠測）は使えません" : null;
  const t = colType(col);
  if (t === "number" && !isNumeric(v)) return "数値ではありません";
  if (t === "choice" && !colOptions(col).includes(v)) return "選択肢にない値です";
  if (t === "date" && !validDate(v)) return "日付ではありません（例: 2026-04-01）";
  if (t === "datetime" && !validDateTime(v)) return "日時ではありません（例: 2026-04-01T09:30）";
  return null;
}
// 数値の列：全角の数字・記号を半角に直す（1文字ずつの置き換えなので、カーソルの位置は変わらない）
export const HALF = { "．": ".", "。": ".", "，": ",", "、": ",", "＋": "+", "－": "-", "−": "-", "ー": "-", "‐": "-", "ｅ": "e", "Ｅ": "E", "　": " " };
export const toHalfNum = (t) => String(t).replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
                                  .replace(/[．。，、＋－−ー‐ｅＥ　]/g, (c) => HALF[c]);
// 日付・日時：2026/4/1、2026年4月1日、2026-4-1 9:30 などを ISO 形式に直す（直せないものはそのまま）
export function toIsoDate(t) {
  const s = toHalfNum(t).replace(/：/g, ":").trim();
  const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/.exec(s);
  return m ? `${m[1]}-${pad2(m[2])}-${pad2(m[3])}` : t;
}
export function toIsoDateTime(t) {
  const s = toHalfNum(t).replace(/：/g, ":").trim();
  const m = /^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?(?:\s+|T)(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
  return m ? `${m[1]}-${pad2(m[2])}-${pad2(m[3])}T${pad2(m[4])}:${m[5]}${m[6] ? ":" + m[6] : ""}` : t;
}
export function normalizeValue(col, v) {
  if (isNA(v)) return v;
  v = String(v ?? "").replace(CTL, "");
  const t = colType(col);
  // 数値・日付・選択肢の項目では「NA」と打てば欠測（これらの型では、もともと正しい値になり得ない）。文字列の項目と行属性では文字のまま
  if (!isAttrCol(col) && t !== "text" && /^\s*na\s*$/i.test(v)) return NA;
  if (t === "number") return toHalfNum(v);
  if (t === "date") return toIsoDate(v);
  if (t === "datetime") return toIsoDateTime(v);
  return v;
}


/* タブ区切り（TSV）：タブ・改行・引用符を含む値は "…" で囲み、中の " は "" にする（表計算ソフトのコピーと同じ形）。
 * 読むときは、"…" で囲んだ値をほどく。閉じていない引用符は、ただの文字として読む。sep を "," にすると CSV も読める */
export const tsvCell = (v) => { const s = String(v ?? ""); return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toTsv = (rows) => rows.map((r) => r.map(tsvCell).join("\t")).join("\n");
export function parseTsv(text, sep = "\t") {
  const s = String(text).replace(/\r\n?/g, "\n").replace(/\n$/, ""), rows = [];
  const stop = (k) => { while (k < s.length && s[k] !== sep && s[k] !== "\n") k++; return k; }; // 次の区切りの位置
  let row = [], i = 0;
  for (;;) {
    let cell = null;
    if (s[i] === '"') {
      let j = i + 1, q = "";
      for (; j < s.length; j++) {
        if (s[j] !== '"') { q += s[j]; continue; }
        if (s[j + 1] === '"') { q += '"'; j++; continue; }
        break;
      }
      // 閉じる引用符のすぐ後ろが区切りか終わりのときだけ、囲んだ値とみなす
      if (j < s.length && (j + 1 === s.length || s[j + 1] === sep || s[j + 1] === "\n")) { cell = q; i = j + 1; }
    }
    if (cell == null) { const k = stop(i); cell = s.slice(i, k); i = k; }
    row.push(cell);
    if (i >= s.length) { rows.push(row); return rows; }
    if (s[i] === "\n") { rows.push(row); row = []; }
    i++;
  }
}
export const csvEscape = (v) => { const s = String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
