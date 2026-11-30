/*
 * Warp Lab の画面：入力の種類の設定（バッジから開くポップオーバー）と、候補一覧（選択肢のセル・外部の DB の名前の欄で共通）。
 */
import { iname, isEmpty, isNA } from "../../shared/long.js";
import { $, el, esc, toast } from "../../shared/ui/dom.js";
import { TYPES, clean, colOptions, colType, isAttrCol } from "../model/values.js";
import { allColumns, attrLoc, itemById } from "../model/table.js";
import { model, pushHistory, state, ui } from "./core.js";
import { badgeHtml, focusTarget } from "./side.js";
import { cellEdited, setCell } from "./grid.js";
import { dbPopHtml, itemDbs, itemLinkEdit, linkByName, linkedNote } from "./dblink.js";
import { refresh } from "./render.js";
import { deletedToast } from "./toolbar.js";

/* ---------- 入力の種類の設定（バッジから開くポップオーバー） ---------- */
export const colById = (id) => itemById(state, id) || attrLoc(state, id)?.attr || null;
// その項目・行属性の値が入るデータのキー（項目なら、その項目のすべての列）
export const dataKeysOf = (id) => attrLoc(state, id) ? [id] : allColumns(state).filter((c) => c.item.id === id).map((c) => c.id);
export const colValues = (id) => dataKeysOf(id).flatMap((k) => state.rows.map((r) => r[k])).filter((v) => !isEmpty(v) && !isNA(v));
export const AUTO_OPTIONS_MAX = 30;   // 選択肢に切り替えたとき、入力済みの値から候補を自動で作る上限（種類の数）
export const pop = { id: null };      // 設定を開いている項目・行属性の id
export const badgeOf = (id) => document.querySelector(`.tbadge[data-id="${CSS.escape(id)}"]`);
export function openTypePop(id) {
  if (pop.id === id) { closeTypePop(); return; }
  pop.id = id;
  renderTypePop();
}
export function closeTypePop() {
  pop.id = null;
  $("typePop").hidden = true;
  document.querySelectorAll(".tbadge.open").forEach((b) => b.classList.remove("open"));
}
// バッジの下に、右端をそろえて出す
export function placeTypePop() {
  const b = badgeOf(pop.id);
  document.querySelectorAll(".tbadge.open").forEach((x) => x.classList.remove("open"));
  if (!b || !b.offsetParent) { closeTypePop(); return; }
  b.classList.add("open");
  const r = b.getBoundingClientRect(), p = $("typePop");
  p.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - p.offsetHeight - 8)) + "px";
  p.style.left = Math.max(8, Math.min(r.right - p.offsetWidth, innerWidth - p.offsetWidth - 8)) + "px";
}
export function renderTypePop() {
  const col = colById(pop.id);
  if (!col) { closeTypePop(); return; }
  const t = colType(col), p = $("typePop");
  const name = isAttrCol(col) ? `行属性「${col.label || "（空）"}」` : `項目「${iname(col)}」`;
  const seg = Object.entries(TYPES).map(([k, d]) => `<button data-type="${k}" class="${k === t ? "on" : ""}">${d.name}</button>`).join("");
  let body = "";
  if (t === "number") body = `<p class="pop-note">数値だけを入力します。全角で打った数字は半角に直します。数値でない値はセルの右上に赤い三角を出して知らせます。</p>`;
  if (t === "text") body = `<p class="pop-note">どんな文字でも入力できます。</p>`;
  if (t === "date") body = `<p class="pop-note">日付を選んで入力します。縦持ちデータには <b>2026-04-01</b> の形で記録します。2026/4/1 の形で貼り付けても直します。</p>`;
  if (t === "datetime") body = `<p class="pop-note">日付と時刻を選んで入力します。縦持ちデータには <b>2026-04-01T09:30</b> の形で記録します。2026/4/1 9:30 の形で貼り付けても直します。</p>`;
  if (t === "choice") {
    const vs = colValues(col.id), opts = colOptions(col);
    const usedN = (o) => vs.filter((v) => v === o).length;
    const missing = [...new Set(vs)].filter((v) => !opts.includes(v));
    body = `<div class="opts">${opts.map((o, i) => `<div class="opt"><span class="no">${i + 1}</span><input data-opt="${i}" spellcheck="false" autocomplete="off" value="${esc(o)}"
        title="名前を変えると、表の同じ値も書き換えます（Alt+↑↓ で並べ替え）"><span class="cnt" title="この値のセルの数">${usedN(o) || ""}</span>
        <button data-delopt="${i}" tabindex="-1" title="この選択肢を削除">×</button></div>`).join("")}
      <div class="opt add"><span class="no"></span><input data-addopt spellcheck="false" autocomplete="off" placeholder="＋ 選択肢を追加（Enter）" title="複数行を貼り付けると、1行ずつ追加します"></div></div>
      ${missing.length ? `<button class="small fromdata" data-fromdata title="${esc(missing.slice(0, 10).join("、"))}">入力済みの値を選択肢に加える（${missing.length} 件）</button>` : ""}
      <p class="pop-note">セルで文字を打つと候補が絞り込まれ、<kbd>Enter</kbd> で決まります。▾ を押すかセルを空にすると一覧が出ます。選択肢にない値は赤い三角で知らせます。</p>`;
  }
  if (!isAttrCol(col) && itemDbs().length) body += dbPopHtml(col);
  p.dataset.id = col.id;
  p.innerHTML = `<div class="pop-h"><b>${esc(name)}</b> に入力する値</div><div class="seg">${seg}</div>${body}`;
  p.hidden = false;
  placeTypePop();
}
// 設定を変える：履歴に積み、表とバッジを描き直す（rerender: ポップオーバーも作り直す）
export function popEdit(id, fn, { rerender = true, focus } = {}) {
  const col = colById(id);
  if (!col) return;
  pushHistory();
  fn(col);
  refresh();
  const b = badgeOf(id);
  if (b) b.outerHTML = badgeHtml(col);
  if (pop.id !== id) return;
  if (rerender) renderTypePop(); else placeTypePop();
  if (focus) $("typePop").querySelector(focus)?.focus();
}
export function setType(id, t) {
  const col = colById(id);
  if (colType(col) === t) return;
  let made = 0;
  popEdit(id, (c) => {
    c.type = t;
    if (t !== "choice" || colOptions(c).length) return;
    const vs = [...new Set(colValues(id))];
    if (vs.length && vs.length <= AUTO_OPTIONS_MAX) { c.options = vs; made = vs.length; }
  }, { focus: t === "choice" ? "[data-addopt]" : null });
  if (made) toast(`入力済みの値から選択肢を ${made} 件作りました`);
}
export function addOptions(id, values) {
  const have = new Set(colOptions(colById(id)));
  const add = [...new Set(values.map(clean).filter((v) => v && !have.has(v)))];
  if (!add.length) { if (values.some((v) => clean(v))) toast("同じ選択肢がすでにあります"); return; }
  popEdit(id, (c) => { c.options = [...colOptions(c), ...add]; }, { focus: "[data-addopt]" });
}
export function deleteOption(id, i) {
  const o = colOptions(colById(id))[i];
  const n = colValues(id).filter((v) => v === o).length;
  popEdit(id, (c) => { c.options.splice(i, 1); });
  deletedToast(`選択肢「${o}」を削除しました` + (n ? `（使用中の ${n} セルには警告を出します）` : ""));
}
// 選択肢の名前を変える。表の同じ値も一緒に書き換える
export function renameOption(id, i, inp) {
  const col = colById(id), old = colOptions(col)[i], nv = clean(inp.value);
  if (old == null || nv === old) return;
  if (!nv || colOptions(col).includes(nv)) {
    toast(nv ? "同じ選択肢がすでにあります" : "選択肢を消すときは × を押してください");
    inp.value = old;
    return;
  }
  let n = 0;
  const keys = dataKeysOf(id);
  popEdit(id, (c) => {
    c.options[i] = nv;
    for (const r of state.rows) for (const k of keys) if (r[k] === old) { r[k] = nv; n++; }
  }, { rerender: false });
  inp.value = nv;
  if (n) toast(`表の ${n} セルも「${nv}」に変えました`);
}
export function moveOption(id, i, d) {
  const j = i + d;
  if (j < 0 || j >= colOptions(colById(id)).length) return;
  popEdit(id, (c) => { [c.options[i], c.options[j]] = [c.options[j], c.options[i]]; }, { focus: `[data-opt="${j}"]` });
}
export function setupTypePop() {
  {
    const p = $("typePop"), idOf = () => p.dataset.id;
    p.addEventListener("click", (e) => {
      const t = e.target.closest("[data-type]");
      if (t) { setType(idOf(), t.dataset.type); return; }
      const d = e.target.closest("[data-delopt]");
      if (d) { deleteOption(idOf(), +d.dataset.delopt); return; }
      if (e.target.closest("[data-unref]")) { itemLinkEdit(idOf(), (c) => { delete c.ref; }); return; }
      if (e.target.closest("[data-fromdata]")) {
        const col = colById(idOf());
        addOptions(idOf(), [...new Set(colValues(col.id))].filter((v) => !colOptions(col).includes(v)));
      }
    });
    p.addEventListener("change", (e) => {
      if (e.target.matches("[data-opt]")) renameOption(idOf(), +e.target.dataset.opt, e.target);
      if (e.target.matches("[data-db]")) {
        const db = e.target.value;
        let note = "";
        itemLinkEdit(idOf(), (c) => { if (db) c.db = db; else delete c.db; delete c.ref; if (db) note = linkedNote([linkByName(c, db, "name")]); });
        if (note) toast(note);
      }
    });
    p.addEventListener("keydown", (e) => {
      const inp = e.target;
      if (e.key === "Escape") { e.preventDefault(); const id = pop.id; closeTypePop(); focusTarget(attrLoc(state, id) ? id : "in:" + id); return; }
      if (e.isComposing || !inp.matches("input")) return;
      if (inp.matches("[data-addopt]") && e.key === "Enter") { e.preventDefault(); addOptions(idOf(), [inp.value]); return; }
      if (!inp.matches("[data-opt]")) return;
      const i = +inp.dataset.opt, dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (e.key === "Enter") {
        e.preventDefault();
        renameOption(idOf(), i, inp);
        (p.querySelector(`[data-opt="${i + 1}"]`) || p.querySelector("[data-addopt]")).focus();
      } else if (dir && e.altKey) { e.preventDefault(); renameOption(idOf(), i, inp); moveOption(idOf(), i, dir); }
      else if (dir) { e.preventDefault(); (p.querySelector(`[data-opt="${i + dir}"]`) || (dir > 0 && p.querySelector("[data-addopt]")))?.focus(); }
    });
    // 複数行を貼り付けたら、1行ずつ選択肢にする
    p.addEventListener("paste", (e) => {
      if (!e.target.matches("[data-addopt]")) return;
      const text = e.clipboardData.getData("text");
      if (!/[\r\n\t]/.test(text.trim())) return;
      e.preventDefault();
      addOptions(idOf(), text.split(/[\r\n\t]+/));
    });
    document.addEventListener("mousedown", (e) => { if (pop.id && !e.target.closest?.("#typePop, .tbadge")) closeTypePop(); });
    document.querySelector("aside").addEventListener("scroll", () => { if (pop.id) placeTypePop(); });
    $("bandScroll").addEventListener("scroll", () => { if (pop.id) placeTypePop(); });
    addEventListener("resize", () => { if (pop.id) placeTypePop(); });
  }
}
/* ---------- 候補一覧（選択肢のセルと、外部の DB の名前の欄で共通） ----------
 * menu.pickFn があれば、選んだときにそれを呼ぶ（外部の DB の名前の欄）。なければ選択肢のセルに入れる */
export const menu = { inp: null, items: [], on: -1, pickFn: null };
// 候補一覧を出す。hints は候補ごとに右に出す添え書き（外部の DB の ID）
export function showMenu(inp, items, on, hints = []) {
  menu.inp = inp; menu.items = items; menu.on = on;
  const m = $("choiceMenu");
  m.replaceChildren(...items.map((o, i) => {
    const d = el("div", (i === on ? "on" : "") + (!hints.length && o === inp.value ? " cur" : ""), o);
    if (hints[i]) d.appendChild(el("span", "hint", hints[i]));
    d.dataset.i = i;
    return d;
  }));
  m.hidden = false;
  const r = inp.getBoundingClientRect();
  m.style.minWidth = r.width + "px";
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  const fitsBelow = r.bottom + m.offsetHeight + 8 <= innerHeight;
  m.style.top = (fitsBelow || r.top < m.offsetHeight + 8 ? r.bottom + 2 : r.top - m.offsetHeight - 2) + "px";
}
// 文字で絞り込む：前方一致 → 部分一致の順（大文字・小文字は区別しない）
export const filterItems = (list, q) => !q ? list : [...list.filter((o) => o.toLowerCase().startsWith(q)), ...list.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q))];
// filter が空なら全部、文字があれば前方一致 → 部分一致の順に絞り込む（そのときは先頭を選んだ状態にする）
export function openChoice(inp, filter) {
  const col = model.columns[+inp.dataset.c];
  if (!col || colType(col) !== "choice") { closeChoice(); return; }
  const q = (filter || "").trim().toLowerCase(), items = filterItems(colOptions(col), q);
  if (!items.length) { closeChoice(); return; }
  menu.pickFn = null;
  showMenu(inp, items, q ? 0 : items.indexOf(inp.value));
}
export function closeChoice() { menu.inp = null; menu.on = -1; menu.pickFn = null; $("choiceMenu").hidden = true; }
export function setMenuOn(i) {
  menu.on = (i + menu.items.length) % menu.items.length;
  [...$("choiceMenu").children].forEach((d, k) => d.classList.toggle("on", k === menu.on));
  $("choiceMenu").children[menu.on]?.scrollIntoView({ block: "nearest" });
}
export function pickChoice(i) {
  const inp = menu.inp, v = menu.items[i], fn = menu.pickFn;
  closeChoice();
  if (fn) { if (v != null) fn(v); return; }
  if (!inp || v == null || inp.value === v) return;
  if (!ui.cellDirty) { pushHistory(); ui.cellDirty = true; }
  inp.value = v;
  setCell(+inp.dataset.r, +inp.dataset.c, v);
  cellEdited(inp);
}
export function setupChoice() {
  {
    const m = $("choiceMenu");
    m.addEventListener("mousedown", (e) => e.preventDefault()); // セルのフォーカスを奪わない
    m.addEventListener("mousemove", (e) => { const d = e.target.closest("[data-i]"); if (d && +d.dataset.i !== menu.on) setMenuOn(+d.dataset.i); });
    m.addEventListener("click", (e) => {
      const d = e.target.closest("[data-i]");
      if (!d) return;
      const inp = menu.inp, db = !!menu.pickFn;
      pickChoice(+d.dataset.i);
      if (!db) inp?.select();
    });
    document.addEventListener("scroll", (e) => { if (menu.inp && e.target !== m) closeChoice(); }, true);
    addEventListener("resize", () => { if (menu.inp) closeChoice(); });
  }
}
