/*
 * Warp Lab の画面：サイドバー：選択・名前の編集・キー操作・ドラッグの共通の仕組み、行属性の一覧、Backspace での2段階の削除。
 */
import { $, esc } from "../../shared/ui/dom.js";
import { TYPES, colOptions, colType } from "../model/values.js";
import { attrLoc, attrsOn, dataCount, mkAttr, normalizeAttrs } from "../model/table.js";
import { ARM_TIMEOUT, BS_PAUSE, adoptMoved, model, newEdit, pushHistory, state, trimNow, ui } from "./core.js";
import { openTypePop, pop } from "./typepop.js";
import { highlightHeader, move } from "./grid.js";
import { refresh, renderAll } from "./render.js";
import { deletedToast } from "./toolbar.js";

/* ---------- サイドバー共通：選択・名前の編集・キー操作・ドラッグ ---------- */
export function setFocused(id) { ui.focusedId = id; decorateLists(); highlightHeader(); }
export function focusNode(id, select = false) {
  const inp = document.querySelector(`#attrList .trow[data-id="${CSS.escape(id || "")}"] input.lbl`);
  if (inp) { inp.focus(); if (select) inp.select(); inp.scrollIntoView({ block: "nearest" }); }
  setFocused(id);
}
// 行属性の id か、項目・条件の欄の data-k（"in:項目id" など。"addval:条件id" は値を追加する欄）にフォーカスする
export function focusTarget(id, select = false) {
  if (!id) return;
  if (attrLoc(state, id)) { focusNode(id, select); return; }
  const inp = id.startsWith("addval:") ? document.querySelector(`[data-addval="${CSS.escape(id.slice(7))}"]`)
                                       : document.querySelector(`aside [data-k="${CSS.escape(id)}"]`);
  if (!inp) return;
  inp.focus();
  if (select) inp.select();
  inp.scrollIntoView({ block: "nearest", inline: "nearest" });
}
// 再構築せずに、エラー表示・選択中の表示だけ更新する
export function decorateLists() {
  const f = ui.focusedId;
  for (const row of document.querySelectorAll("#attrList .trow")) {
    // 名前の欄の色で知らせる（項目の欄と同じ見せ方）
    const e = model.nodeErr.get(row.dataset.id), inp = row.querySelector("input.lbl");
    inp.classList.toggle("err", !!e);
    inp.title = e || "";
    row.classList.toggle("focus", row.dataset.id === f);
  }
}
export function decorateBands() {
  for (const inp of $("items").querySelectorAll("input.name")) {
    const e = model.itemErr.get(inp.dataset.k.slice(3));
    inp.classList.toggle("err", !!e);
    inp.title = e || "";
  }
  for (const p of $("bands").querySelectorAll(".cpill")) p.classList.toggle("err", model.condErr.has(p.dataset.id));
}
// 構造を変える操作：履歴に積み、データを新しい列へ移して全体を再描画し、指定の欄にフォーカスする
//   focus  : 操作後にフォーカスする行属性の id か欄の data-k（関数なら操作後に評価）。省略するとフォーカスを動かさない
//   select : フォーカスした欄の文字を全選択する
//   history: false なら履歴に積まない
//   after  : データを移したあとに行う後片付け（消した条件・値のデータを消すなど）
export function structural(fn, { focus, select = false, history = true, after } = {}) {
  if (history) pushHistory();
  trimNow(); // 編集中の欄は作り直すと確定しない（change が来ない）ので、ここで整える
  fn();
  ui.edit = newEdit();
  ui.kedit = { k: null, dirty: false };
  normalizeAttrs(state);
  adoptMoved();
  after?.();
  renderAll();
  if (focus === undefined) return;
  focusTarget(typeof focus === "function" ? focus() : focus, select);
}
// 削除の通知に出す名前（名前を消してから削除したときは、消す前の名前）
export const displayName = (id, label) => label || (ui.edit.id === id ? ui.edit.startLabel : "") || "（空欄）";
// id の名前欄を編集して履歴を積んだばかりか（そのまま削除したら、編集と削除を1回の元に戻すで戻す）
export const editedNow = (id) => ui.edit.id === id && ui.edit.dirty;
// 名前欄の編集。idOf: 欄 → id、labelOf: id → 今の名前、setLabel: (id, 欄) → 名前を state に書く
export function wireLabelEdit(container, { idOf, labelOf, setLabel }) {
  container.addEventListener("focusin", (e) => {
    if (!e.target.matches("input.lbl")) return;
    const id = idOf(e.target);
    ui.edit = newEdit(id, labelOf(id));
    if (ui.focusedId !== id) setFocused(id);
  });
  container.addEventListener("input", (e) => {
    if (!e.target.matches("input.lbl")) return;
    const id = idOf(e.target);
    if (ui.edit.id !== id) ui.edit = newEdit(id, labelOf(id)); // フォーカスイベントが来なかった場合の保険
    if (!ui.edit.dirty) { pushHistory(); ui.edit.dirty = true; }
    setLabel(id, e.target);
    refresh({ keepBody: true });
  });
}
// 名前欄のキー操作。ops: addAfter, moveBy, neighbor(id, ±1), canDelete, delete
export function wireRowKeys(container, ops) {
  container.addEventListener("keydown", (e) => {
    const t = e.target;
    if (!t.matches("input.lbl")) return;
    const row = t.closest(".trow"), id = row.dataset.id;
    const dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); ops.addAfter(id); }
    else if (dir && e.altKey) { e.preventDefault(); ops.moveBy(id, dir); }
    else if (dir) { e.preventDefault(); const next = ops.neighbor(id, dir); if (next) focusNode(next.id); }
    else if (e.key === "Backspace" && t.value === "" && ops.canDelete(id)) {
      e.preventDefault();
      if (!e.repeat) armDelete(row, id, ops.delete);
    }
  });
}
// ⋮⋮ を掴んだときだけ行をドラッグできるようにし、落とす場所の目印と後片付けを行う
//   target(e, dragId) → { el, pos, ... }（落とせない場所なら null）。el に "drop-" + pos のクラスを付ける
//   drop(dragId, target)
export const DROP_CLASSES = ["drop-before", "drop-after", "drop-here"];
export function wireDrag(container, { target, drop }) {
  let dragId = null;
  const clear = () => container.querySelectorAll(DROP_CLASSES.map((c) => "." + c).join())
    .forEach((x) => x.classList.remove(...DROP_CLASSES));
  container.addEventListener("mousedown", (e) => {
    const h = e.target.closest(".handle");
    if (h) h.closest(".trow").draggable = true;
  });
  container.addEventListener("dragstart", (e) => {
    const row = e.target.closest(".trow");
    dragId = row.dataset.id;
    row.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragId);
  });
  container.addEventListener("dragover", (e) => {
    if (!dragId) return;
    const t = target(e, dragId);
    clear();
    if (!t) return;
    e.preventDefault();
    t.el.classList.add("drop-" + t.pos);
  });
  container.addEventListener("dragleave", (e) => { if (!container.contains(e.relatedTarget)) clear(); });
  container.addEventListener("drop", (e) => {
    if (!dragId) return;
    const t = target(e, dragId);
    clear();
    if (!t) return;
    e.preventDefault();
    const id = dragId;
    dragId = null;
    drop(id, t);
  });
  container.addEventListener("dragend", () => {
    clear();
    container.querySelectorAll(".trow[draggable]").forEach((r) => { r.draggable = false; r.classList.remove("dragging"); });
    dragId = null;
  });
}
// 入力の種類のバッジ（項目と行属性に付ける）
export function badgeHtml(col) {
  const t = colType(col);
  const n = t === "choice" ? `<span class="n">${colOptions(col).length}</span>` : "";
  return `<button class="tbadge t-${t}${pop.id === col.id ? " open" : ""}" data-act="editType" data-id="${esc(col.id)}" tabindex="-1"
    title="入力の種類: ${TYPES[t].name}（クリックで変更）"><span>${TYPES[t].name}${n}</span></button>`;
}
/* ---------- 行属性の一覧 ---------- */
export const SIDE_LABEL = { left: "表の左端", right: "表の右端" };
// 1つの一覧。1行は「⋮⋮・名前・表の位置（左／右）・入力・×」（列の位置は項目の欄とそろえる）
export function renderAttrs() {
  const e = esc;
  $("attrList").innerHTML = `<div class="colhead"><span class="c-h"></span><span class="c-n">名前</span><span class="c-2">表の位置</span><span class="c-t">入力</span><span class="c-x"></span></div>` +
    (state.attrs.length ? "" : `<div class="none">まだありません（例: 個体ID、日付、備考）</div>`) +
    state.attrs.map((a) => `<div class="trow" data-id="${e(a.id)}" data-side="${a.side}">
      <span class="handle" title="ドラッグして並べ替え">⋮⋮</span>
      <input class="lbl k-attr" value="${e(a.label)}" placeholder="名前（例: 個体ID）" spellcheck="false" autocomplete="off">
      <span class="side" title="表の左端・右端のどちらに置くか">${["left", "right"].map((s) =>
        `<button class="${a.side === s ? "on" : ""}" data-act="setSide" data-side="${s}" tabindex="-1" title="${SIDE_LABEL[s]}に置く">${s === "left" ? "左" : "右"}</button>`).join("")}</span>
      ${badgeHtml(a)}
      <button class="xdel" data-act="delete" tabindex="-1" title="この行属性を削除">×</button></div>`).join("") +
    `<button class="add" data-addattr="left" title="表の左端に行属性を追加"><b>＋</b>行属性を追加</button>`;
}
export const attrOps = {
  // afterId の後ろ、なければ side の並びの最後に追加
  add(side, afterId) {
    const a = mkAttr("新しい属性", side);
    structural(() => {
      const i = afterId ? attrLoc(state, afterId).index + 1 : side === "right" ? state.attrs.length : attrsOn(state, "left").length;
      state.attrs.splice(i, 0, a);
    }, { focus: a.id, select: true });
  },
  addAfter(id) { attrOps.add(attrLoc(state, id).attr.side, id); },
  // 表の左端・右端を切り替える（反対側の並びの、表の中央寄りに入る）
  setSide(id, side) {
    const { attr, index } = attrLoc(state, id);
    if (attr.side === side) return;
    structural(() => {
      state.attrs.splice(index, 1);
      attr.side = side;
      state.attrs.splice(attrsOn(state, "left").length, 0, attr);
    });
  },
  delete(id) {
    const { attr, index } = attrLoc(state, id);
    const what = `行属性「${displayName(id, attr.label)}」`;
    if (dataCount(state, (k) => k === id) && !confirm(`${what}に入力済みのデータがあります。削除しますか？（元に戻すで復元できます）`)) return;
    structural(() => {
      state.attrs.splice(index, 1);
      for (const r of state.rows) delete r[id];
    }, { focus: () => (state.attrs[index - 1] || state.attrs[index])?.id ?? null, history: !editedNow(id) });
    deletedToast(`${what}を削除しました`);
  },
  moveBy(id, d) {
    const { attr, index } = attrLoc(state, id);
    const j = index + d, other = state.attrs[j];
    if (!other || other.side !== attr.side) return;
    structural(() => { [state.attrs[index], state.attrs[j]] = [other, attr]; }, { focus: id });
  },
  editType: (id) => openTypePop(id),
};
export function setupAttrs() {
  $("attrList").addEventListener("click", (e) => {
    const add = e.target.closest("[data-addattr]");
    if (add) { attrOps.add(add.dataset.addattr); return; }
    const b = e.target.closest("[data-act]");
    if (b) attrOps[b.dataset.act](b.closest(".trow").dataset.id, b.dataset.side);
  });
  wireLabelEdit($("attrList"), {
    idOf: (inp) => inp.closest(".trow").dataset.id,
    labelOf: (id) => attrLoc(state, id).attr.label,
    setLabel(id, inp) { attrLoc(state, id).attr.label = inp.value; },
  });
  wireRowKeys($("attrList"), {
    ...attrOps,
    neighbor: (id, d) => state.attrs[attrLoc(state, id).index + d],
    canDelete: () => true,
  });
  // ドラッグで並べ替え（落とした先の行と同じ側に入る。表の位置は行の切り替えでも変えられる）
  wireDrag($("attrList"), {
    target(e, dragId) {
      const row = e.target.closest(".trow");
      if (!row || row.dataset.id === dragId) return null;
      const r = row.getBoundingClientRect();
      return { el: row, id: row.dataset.id, side: row.dataset.side, pos: e.clientY - r.top < r.height / 2 ? "before" : "after" };
    },
    drop(id, t) {
      structural(() => {
        const { attr, index } = attrLoc(state, id);
        state.attrs.splice(index, 1);
        attr.side = t.side;
        state.attrs.splice(attrLoc(state, t.id).index + (t.pos === "after" ? 1 : 0), 0, attr);
      }, { focus: id });
    },
  });
}
/* ---------- Backspace での削除（2段階。行属性の名前欄） ----------
 * 1回目で行を赤くして予告し、続けてもう一度押すと削除する。
 * 押しっぱなし（キーリピート）では削除しないので、文字を消しすぎて行まで消えることがない。
 * さらに、連打で文字を消している最中（直前の Backspace から間が空いていない）は予告もしない。
 * Backspace 以外のキー・クリック・入力で予告を取り消す。
 */
export const arm = { id: null, timer: null, prevAt: 0, lastAt: 0 }; // 予告中の id と、直近2回の Backspace の時刻
export function armDelete(row, id, doDelete) {
  if (arm.id === id) { disarm(); doDelete(id); return; }
  if (arm.lastAt - arm.prevAt < BS_PAUSE) return; // 連打の勢いでは予告しない（空欄で止まるだけ）
  disarm();
  arm.id = id;
  row.classList.add("arm");
  arm.timer = setTimeout(disarm, ARM_TIMEOUT);
}
export function disarm() {
  clearTimeout(arm.timer);
  arm.id = null;
  document.querySelectorAll(".trow.arm").forEach((r) => r.classList.remove("arm"));
}
export function setupBackspace() {
  // capture で、各欄の keydown より先に Backspace の時刻を記録する
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Backspace") { if (arm.id) disarm(); return; }
    if (!e.repeat) { arm.prevAt = arm.lastAt; arm.lastAt = Date.now(); }
  }, true);
  document.addEventListener("mousedown", () => { if (arm.id) disarm(); }, true);
  document.addEventListener("input", () => { if (arm.id) disarm(); }, true);
}
