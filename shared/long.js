/*
 * 縦持ちデータの約束（Warp Lab と Weft Lab とサーバーで共通。VISION.md の「縦持ちデータの列」「保存の形式」）。
 * ブラウザの画面に依存しない。Weft Lab が使い、Warp Lab もこれから切り替えていく。
 *
 * アップロード形式（format: "warp-lab-long"）
 *   id      ：データセットの id（UUID。アップロードのときに振る）
 *   columns ：[{ name, role }]。role は row（行番号）・attr（行属性）・cond（条件）・item（項目）・value（値）・unit（単位）・type（型）・key（外部の鍵）
 *             key の列は外部の DB の ID（組織の設定の ID の列。../shared/site.js）。{ name, role: "key", db: DB の id, of: 横に付けた列の名前 }。
 *             どの DB の鍵かは列の情報に持つので、組織の設定を持たないアプリでも普通の列として読める
 *   rows    ：縦持ちの表の行。値の列は 未入力 ""・NA null・それ以外は入力したままの文字。掛からない条件は null
 *   structure：作るアプリで開き直すための構造（使うアプリは読まない）
 *   meta    ：データの情報（版 2 から）。データを開かなくても中身が分かるように、ファイルの先頭に置く（サーバーは受け取るときに抜き出して索引にする）
 *     name    ：データの名前（上の title と同じ。title は版 1 から）
 *     project ：{ id, name }（組織の設定にプロジェクトの DB があるときだけ。id はその DB の ID）
 *     tags    ：[タグ]（組織の設定の候補にないタグも入る）
 *     period  ：データの時期 { from: 年, to: 年 }（試験を行った時期。粒度は年。アップロードには必須。表の日付から案を出し、人が確かめる。guessPeriod）
 *     attrs   ：[行属性の名前]（値は入れない）
 *     items   ：[{ name, unit, type, db?, key? }]（type は型の列の名前。db・key は外部の DB と連携した項目だけ）
 *     conds   ：[{ name, values: [値], db?, keys? }]（keys は values と同じ順の ID）
 *     counts  ：{ rows: 値のある行, records: 縦持ちの行, values: 値の入った数（NA を除く）, na: NA の数 }
 *   名前・プロジェクト・タグ・時期は人が入れ、ほかは書き出すときに表から作る（人は直さない）
 */
export const UPLOAD_FORMAT = "warp-lab-long";
export const UPLOAD_VERSION = 2;
const UPLOAD_READS = [1, 2]; // 読める版

// 決まった名前の列（行属性・条件の名前には使えない）
export const ROWNO = "行番号";
export const ITEM_COL = "項目";
export const VALUE_COL = "値";
export const UNIT_COL = "単位";
export const TYPE_COL = "型";
export const DATASET_COL = "データセット"; // Weft Lab がつなぐときに左端に足す列
export const RESERVED = [DATASET_COL, ROWNO, ITEM_COL, VALUE_COL, UNIT_COL, TYPE_COL];

// 型の列に入る名前（入力の種類）
export const TYPE_NAMES = ["数値", "文字列", "選択肢", "日付", "日時"];
// 型として読めるか（文字列・選択肢は何でも読める）。未入力 "" と NA null は型を問わない
const TYPE_TEST = {
  数値: (v) => /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(v),
  日付: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v),
  日時: (v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v),
};
export const readableAs = (type, v) => v == null || v === "" || !TYPE_TEST[type] || TYPE_TEST[type](String(v));

/* アップロード形式の JSON を、使う側が読む形（データセット）にする。読めないときは理由を投げる。
 * 使うのは縦持ちの表（columns・rows）と id・表題だけで、構造（structure）は見ない */
export function readUpload(obj, fileName = "") {
  if (obj?.format !== UPLOAD_FORMAT) throw new Error("アップロード用のファイル（Warp Lab の「データをアップロード」で書き出したもの）ではありません");
  if (!UPLOAD_READS.includes(obj.version)) throw new Error("この版のアプリでは読めないアップロード形式です");
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  if (!id) throw new Error("データセットの id がありません");
  const columns = (obj.columns || []).map((c) => ({ name: String(c?.name ?? "").trim(), role: String(c?.role ?? ""),
    ...(c?.role === "key" ? { db: String(c.db ?? ""), of: String(c.of ?? "") } : {}) }));
  for (const role of ["row", "item", "value", "unit", "type"]) {
    if (columns.filter((c) => c.role === role).length !== 1) throw new Error(`「${roleName(role)}」の列がちょうど1つではありません`);
  }
  const names = new Set();
  for (const c of columns) {
    if (!["row", "attr", "cond", "item", "value", "unit", "type", "key"].includes(c.role)) throw new Error(`列「${c.name}」の役割（${c.role}）が分かりません`);
    if (!c.name) throw new Error("名前のない列があります");
    if (names.has(c.name)) throw new Error(`列「${c.name}」が2つあります`);
    names.add(c.name);
    if ((c.role === "attr" || c.role === "cond" || c.role === "key") && RESERVED.includes(c.name)) throw new Error(`列「${c.name}」は決まった列の名前なので、行属性・条件には使えません`);
  }
  if (!Array.isArray(obj.rows)) throw new Error("縦持ちの表（rows）がありません");
  const rows = obj.rows.map((r, i) => {
    if (!Array.isArray(r) || r.length !== columns.length) throw new Error(`${i + 1} 行目の列の数が見出しと合いません`);
    return r.map((v) => (v == null ? null : typeof v === "number" ? v : String(v)));
  });
  const meta = readMeta(obj.meta);
  return { id, title: String(obj.title ?? meta?.name ?? "").trim(), meta, fileName: String(fileName), savedAt: String(obj.savedAt ?? ""), columns, rows };
}
// データの情報（meta）を確かめて使う形にする。なければ null（版 1）。使う側が読むのは名前・プロジェクト・タグだけでもよい
export function readMeta(m) {
  if (!m || typeof m !== "object") return null;
  const s = (v) => String(v ?? "").trim(), list = (a) => (Array.isArray(a) ? a : []);
  const p = m.project && typeof m.project === "object" ? { id: s(m.project.id), name: s(m.project.name) } : null;
  // 画面に出す欄は、文字は文字・数は数にしておく（ほかの人がアップロードしたデータなので、思わぬ形のものも来る）
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const c = m.counts && typeof m.counts === "object" ? { rows: num(m.counts.rows), records: num(m.counts.records), values: num(m.counts.values), na: num(m.counts.na) } : null;
  const items = list(m.items).map((it) => ({ name: s(it?.name), unit: s(it?.unit), type: s(it?.type), ...(it?.db ? { db: s(it.db), key: s(it.key) } : {}) }));
  const conds = list(m.conds).map((x) => ({ name: s(x?.name), values: list(x?.values).map(s), ...(x?.db ? { db: s(x.db), keys: list(x.keys).map(s) } : {}) }));
  return { ...m, name: s(m.name), project: p && (p.id || p.name) ? p : null, tags: [...new Set(list(m.tags).map(s).filter(Boolean))], period: readPeriod(m.period),
           attrs: list(m.attrs).map(s), items, conds, counts: c };
}
/* データの時期（年）。{ from, to } の年を確かめる。to がなければ from と同じ年。読めなければ null（時期不明） */
export const YEAR_MIN = 1900, YEAR_MAX = 2100;
const toYear = (v) => { const t = String(v ?? "").normalize("NFKC").trim(); const n = /^\d{4}$/.test(t) ? +t : NaN; return n >= YEAR_MIN && n <= YEAR_MAX ? n : null; };
export function readPeriod(p) {
  if (!p || typeof p !== "object") return null;
  const from = toYear(p.from), to = p.to == null || p.to === "" ? from : toYear(p.to);
  return from && to && from <= to ? { from, to } : null;
}
/* 縦持ちの表（columns・rows）から、データの時期の案を出す。拾うのは
 *   行属性・条件の値が日付・日時（2024-06-10 など）／名前が「年」「年度」で終わる行属性・条件の4桁の年（試験年 2024 など）／型が日付・日時の項目の値
 * 返すのは { from, to, cols: 拾った列の名前 } か、拾えなければ null */
export function guessPeriod(columns, rows) {
  const it = columns.findIndex((c) => c.role === "type"), iv = columns.findIndex((c) => c.role === "value"), ii = columns.findIndex((c) => c.role === "item");
  const years = [], cols = new Set();
  const add = (y, name) => { if (y >= YEAR_MIN && y <= YEAR_MAX) { years.push(y); cols.add(name); } };
  const dateYear = (v) => { const m = /^(\d{4})-\d{2}-\d{2}/.exec(String(v ?? "")); return m ? +m[1] : null; };
  columns.forEach((c, i) => {
    if (c.role !== "attr" && c.role !== "cond") return;
    const isYear = /(年|年度)$/.test(c.name);
    for (const r of rows) { const v = r[i]; if (v == null || v === "") continue; const y = dateYear(v) ?? (isYear ? toYear(v) : null); if (y) add(y, c.name); }
  });
  if (it >= 0 && iv >= 0) for (const r of rows) if (r[it] === "日付" || r[it] === "日時") { const y = dateYear(r[iv]); if (y) add(y, String(r[ii] ?? "")); }
  return years.length ? { from: Math.min(...years), to: Math.max(...years), cols: [...cols] } : null;
}
// 画面に出す時期（2024年・2024〜2025年）
export const periodText = (p) => (!p ? "" : p.from === p.to ? `${p.from}年` : `${p.from}〜${p.to}年`);
const roleName = (role) => ({ row: ROWNO, item: ITEM_COL, value: VALUE_COL, unit: UNIT_COL, type: TYPE_COL }[role] || role);

/* ---- 書き出しの小さな道具 ---- */
export const csvEscape = (v) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// Excel で文字化けしないよう BOM を付ける。NA（null）は「NA」と書く
export const toCsv = (header, rows) => "﻿" + [header, ...rows].map((r) => r.map((v) => csvEscape(v === null ? "NA" : v)).join(",")).join("\r\n");
export const toTsv = (header, rows) => [header, ...rows].map((r) => r.map((v) => {
  const s = v === null ? "NA" : v == null ? "" : String(v);
  return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}).join("\t")).join("\r\n");

/* ---- 画面の中で値を扱う道具（Warp Lab と同じ決まり） ----
 * 画面の中では、NA（測れなかった）を NA の印（文字の「NA」と区別するための制御文字つきの文字）で持つ。
 * アップロード形式・Weft Lab のつないだ表では null。どちらも NA として読む */
export const NA = "\u0000NA";
export const isNA = (v) => v === NA;
export const isEmpty = (v) => (v ?? "") === "";
export const isNumeric = (v) => /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(String(v));
export const disp = (v) => (isNA(v) ? "NA" : v ?? "");
// 項目の名前（空なら「（項目）」）と、単位つきの名前（例: 草丈 (cm)）
export const iname = (it) => it.name.trim() || "（項目）";
export const itemLabel = (it) => iname(it) + (it.unit.trim() ? ` (${it.unit.trim()})` : "");

/* ---- 表記の機械的な正規化（VISION.md「表記の機械的な正規化」） ----
 * 直しても情報が変わらない置き換えだけを、規則の表に並べる。上から順に当てる。
 * 直す文字を足す・外すときは、TEXT_RULES の行を足す・消すだけでよい（入力・貼り付け・読み込みのどこからも、この表を通る）。
 * NFKC で文字列全体をまとめて直すことはしない（「m²」→「m2」、「①」→「1」のように意味が変わる置き換えまで入るため）。
 * 記号（全角の（）・．など、半角の ｡｢｣､･）は、直すかどうか決めていないので入れていない */
const toHalf = (s) => s.replace(/./g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
export const TEXT_RULES = [
  // Ａ〜Ｚ・ａ〜ｚ・０〜９ → A〜Z・a〜z・0〜9
  { label: "全角の英数字", re: /[Ａ-Ｚａ-ｚ０-９]+/g, to: toHalf },
  // ｦ〜ﾝ・ｰ・ﾞ・ﾟ → 全角のカナ。濁点・半濁点は前の字とまとめる（ｶﾞ → ガ）。まとめられない濁点は ゛ ゜ にする
  { label: "半角のカナ", re: /[ｦ-ﾟ]+/g, to: (s) => s.normalize("NFKC").replace(/゙/g, "゛").replace(/゚/g, "゜") },
];
// 規則をすべて当てた文字列（NA の印と文字でないものは、そのまま返す）
export function normalizeText(v, rules = TEXT_RULES) {
  if (typeof v !== "string" || isNA(v)) return v;
  return rules.reduce((s, r) => s.replace(r.re, r.to), v);
}
// その文字列に当たる規則の名前（知らせる文に使う）
export const textFixes = (v, rules = TEXT_RULES) =>
  typeof v !== "string" || isNA(v) ? [] : rules.filter((r) => { r.re.lastIndex = 0; return r.re.test(v); }).map((r) => r.label);

// 決まった名前の列 → 役割
export const LONG_FIXED = { [ROWNO]: "row", [ITEM_COL]: "item", [VALUE_COL]: "value", [UNIT_COL]: "unit", [TYPE_COL]: "type" };
// 型の名前（縦持ちデータの「型」の列）→ 入力の種類（Warp Lab の内部の名前）
export const TYPE_CODE = { 数値: "number", 文字列: "text", 選択肢: "choice", 日付: "date", 日時: "datetime" };
