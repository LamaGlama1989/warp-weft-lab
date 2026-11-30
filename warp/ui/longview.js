/*
 * Warp Lab の画面：縦持ちで確認のタブ（絞り込み）と、CSV の書き出し・コピー。
 */
import { disp, isEmpty, isNumeric } from "../../shared/long.js";
import { $, el, esc, safeName, toast } from "../../shared/ui/dom.js";
import { csvEscape, toTsv } from "../model/values.js";
import { vals } from "../model/table.js";
import { toLong } from "../model/records.js";
import { LONG_PREVIEW_MAX, hooks, model, state } from "./core.js";
import { condDbs, itemDbs } from "./dblink.js";

/* ---------- 縦持ちデータ（1つの値が1行。作り方は warp/model/records.js） ---------- */
export function longData() { return toLong(state, model, { itemDbs: itemDbs(), condDbs: condDbs() }); }
// 縦持ちのタブ・CSV 用（文字にする。欠測は「NA」、掛からない条件は空欄）。skipEmpty なら未入力の行を出さない
export function longRecords() {
  const skip = $("skipEmpty").checked, { columns, rows } = longData();
  const valueCol = columns.findIndex((c) => c.role === "value");
  const kinds = columns.map((c) => c.role === "attr" ? "k-attr" : c.role === "cond" ? c.src : c.role === "item" ? "k-item" : null);
  return { headers: columns.map((c) => c.name), kinds, valueCol,
           rows: rows.filter((r) => !(skip && isEmpty(r[valueCol]))).map((r) => r.map((x, i) => i === 0 ? x : disp(x ?? ""))) };
}
// 縦持ちで確認の絞り込み：列の名前 → 外した値。外した値だけを覚えるので、あとから増えた値は表示する側に入る
export const lf = new Map();
// 絞り込みに使う列：行番号と値の列のほか全部（項目・単位・型も）
export const lfCols = (headers, valueCol) => headers.map((h, i) => ({ h, i })).filter(({ i }) => i !== 0 && i !== valueCol);
export const lfPass = (cols) => (r) => cols.every(({ h, i }) => !lf.get(h)?.has(String(r[i])));
export function renderLongSide(headers, rows, valueCol) {
  const e = esc, cols = lfCols(headers, valueCol);
  for (const k of [...lf.keys()]) if (!cols.some((c) => c.h === k) || !lf.get(k).size) lf.delete(k); // なくなった列は忘れる
  $("lfCols").innerHTML = cols.map(({ h, i }) => {
    const cnt = new Map();
    for (const r of rows) { const v = String(r[i]); cnt.set(v, (cnt.get(v) || 0) + 1); }
    const off = lf.get(h), on = cnt.size - [...cnt.keys()].filter((v) => off?.has(v)).length;
    return `<div class="lf-col"><div class="lf-head"><span>${e(h)}</span><span class="n${on < cnt.size ? " on" : ""}">${on < cnt.size ? `${on} / ` : ""}${cnt.size} 種類</span>` +
      `<button class="link" data-lfall="${e(h)}">すべて</button><button class="link" data-lfnone="${e(h)}">外す</button></div><div class="lf-vals">` +
      [...cnt].map(([v, n]) => `<label><input type="checkbox" data-lfcol="${e(h)}" value="${e(v)}"${off?.has(v) ? "" : " checked"}>` +
        `<span class="v${v === "" ? " blank" : ""}">${v === "" ? "（空欄）" : e(v)}</span><span class="c">${n}</span></label>`).join("") + `</div></div>`;
  }).join("");
  $("lfClear").hidden = !lf.size;
}
export function setupLong() {
  {
    const side = $("longSide");
    side.addEventListener("change", (e) => {
      const t = e.target, h = t.dataset.lfcol;
      if (h == null) return;
      if (!lf.has(h)) lf.set(h, new Set());
      if (t.checked) lf.get(h).delete(t.value); else lf.get(h).add(t.value);
      renderLong();
    });
    side.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.id === "lfClear") lf.clear();
      else if (b.dataset.lfall != null) lf.delete(b.dataset.lfall);
      else if (b.dataset.lfnone != null) lf.set(b.dataset.lfnone, new Set([...side.querySelectorAll("input[data-lfcol]")].filter((x) => x.dataset.lfcol === b.dataset.lfnone).map((x) => x.value)));
      else return;
      renderLong();
    });
  }

  $("btnCsv").addEventListener("click", () => {
    const errs = model.errors;
    if (errs.length && !confirm(`確認が必要な点が ${errs.length} 件あります。このまま出力しますか？\n\n` + errs.slice(0, 5).map((m) => "・" + m.text).join("\n"))) return;
    const { headers, rows } = longRecords();
    hooks.download(`${fileBase()}_long.csv`, "﻿" + [headers, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  });
  $("btnCopyLong").addEventListener("click", async () => {
    const { headers, rows } = longRecords();
    try { await navigator.clipboard.writeText(toTsv([headers, ...rows])); toast("表をコピーしました（表計算ソフトに貼り付けられます）"); }
    catch { toast("コピーできませんでした"); }
  });
}
export function renderLong() {
  const { headers, rows: all, kinds, valueCol } = longRecords();
  renderLongSide(headers, all, valueCol);
  const rows = all.filter(lfPass(lfCols(headers, valueCol)));
  const thead = el("thead"), htr = el("tr");
  headers.forEach((h, i) => {
    const k = kinds[i], th = el("th", typeof k === "string" ? k : k ? "cc" : "", h);
    if (k && typeof k === "object") th.style.setProperty("--h", k.h);
    htr.appendChild(th);
  });
  thead.appendChild(htr);
  const tbody = el("tbody");
  rows.slice(0, LONG_PREVIEW_MAX).forEach((r) => {
    const tr = el("tr");
    r.forEach((v, i) => tr.appendChild(el("td", i === valueCol && isNumeric(v) ? "num" : "", String(v))));
    tbody.appendChild(tr);
  });
  $("longTable").replaceChildren(thead, tbody);
  const errs = model.errors.length;
  $("lfCount").textContent = rows.length < all.length ? `${rows.length} / ${all.length} レコード` : "";
  $("longStatus").textContent = (rows.length < all.length ? `${rows.length} / ${all.length} レコード（絞り込み中）` : `${rows.length} レコード`) + ` × ${headers.length} 列` +
    (rows.length > LONG_PREVIEW_MAX ? `（先頭 ${LONG_PREVIEW_MAX} 件のみ表示）` : "") +
    (errs ? ` ／ ⚠ 確認が必要な点が ${errs} 件あります（左の欄を参照）` : "");
}
export const fileBase = () => safeName(state.title, "table");
