/*
 * Warp Lab の画面：再描画のまとめ（renderAll・refresh・cellsChanged）と解析（buildModel）、ブラウザへの自動保存と画面の設定。
 */
import { readPeriod } from "../../shared/long.js";
import { $, LONG_TOAST_MS, el, toast } from "../../shared/ui/dom.js";
import { dataCount, purge } from "../model/table.js";
import { analyzeTable } from "../model/analyze.js";
import { cleanProject, cleanTags, newTable } from "../model/formats.js";
import { SAVE_DELAY, STORAGE_KEY, TEST, adoptMoved, model, pushHistory, setModel, state, ui, undo } from "./core.js";
import { decorateBands, decorateLists, renderAttrs } from "./side.js";
import { renderBands } from "./bands.js";
import { closeTypePop, pop, renderTypePop } from "./typepop.js";
import { renderGrid, renderRecbar, updateGridStatus } from "./grid.js";
import { lf, renderLong } from "./longview.js";
import { projectJson } from "./files.js";
import { condDbs, dbs, keyCols, linkedNames, missingIds } from "./dblink.js";
import { fm, longShown, renderForm } from "./form.js";
import { renderGw, renderStats, sx } from "./analysis.js";
import { deletedToast, savePrefs, syncForm } from "./toolbar.js";
import { renderMetaChip } from "./meta.js";

/* ---------- 解析（列の一覧・検証） ---------- */
// 解析（warp/model/analyze.js）。外部の DB との連携の様子は、この画面が持っている DB から渡す
export function buildModel() {
  return analyzeTable(state, {
    selCond: ui.selCond, keyCols: keyCols(), condDbs: condDbs(),
    missingNames: missingIds().reduce((n, m) => n + m.names.length, 0),
    goneIds: linkedNames().filter((x) => x.o.ref && dbs.get(x.db)?.data && !dbs.get(x.db).data.byKey.has(x.o.ref)),
  });
}
/* ---------- 再描画のまとめ（先頭のコメントを参照） ---------- */
export function renderAll() {
  // 帯の表・編集欄の入力中なら、作り直したあとも同じ欄にフォーカスを戻す
  const a = document.activeElement;
  const keep = a?.closest?.("#itemSec, #bandSec") && a.matches("input[data-k], input[data-addval]")
    ? { q: a.dataset.k ? `[data-k="${CSS.escape(a.dataset.k)}"]` : `[data-addval="${CSS.escape(a.dataset.addval)}"]`, pos: a.selectionStart } : null;
  adoptMoved();
  setModel(buildModel());
  renderAttrs();
  renderBands();
  refresh();
  renderMetaChip(); // DB を読んだあとに、プロジェクトの名前が DB の名前に変わることがある
  if (pop.id) renderTypePop();
  if (keep) {
    const e = document.querySelector("aside " + keep.q);
    if (e && e !== document.activeElement) { e.focus({ preventScroll: true }); try { e.setSelectionRange(keep.pos, keep.pos); } catch {} }
  }
}
// keepBody: 名前だけが変わったとき（表の形が同じなら、表は見出しだけ描き直す）
export function refresh({ keepBody = false } = {}) {
  adoptMoved();
  setModel(buildModel());
  // 表示している画面だけ描く（表に切り替えたときにも refresh で描き直す）
  if (fm.mode === "form") renderForm(); else if (fm.mode === "stats") renderStats(); else if (fm.mode === "graph") renderGw(); else { renderGrid({ keepBody }); renderRecbar(); if (longShown()) renderLong(); }
  renderMessages();
  decorateLists();
  decorateBands();
  $("valCount").textContent = model.measures.length ? `1行に ${model.measures.length} 個の値` : "";
  // 帯を外すなどして入力済みのデータが表から外れたら知らせる（データは消さずに残している）
  if (ui.hiddenN != null && model.hidden > ui.hiddenN)
    toast(`入力済みのデータ ${model.hidden - ui.hiddenN} セルが表から外れました（戻すと再び表示されます）`, LONG_TOAST_MS, { label: "元に戻す（Ctrl+Z）", run: undo });
  ui.hiddenN = model.hidden;
  scheduleSave();
}
export function cellsChanged() {
  updateGridStatus();
  renderRecbar();
  if (longShown()) renderLong();
  scheduleSave();
}
export function renderMessages() {
  $("msgBox").hidden = !model.msgs.length;
  $("msgs").replaceChildren(...model.msgs.map((m) => {
    const li = el("li", m.level, m.text);
    if (m.purge) { const b = el("button", "small", "このデータを削除"); b.dataset.purge = "1"; li.appendChild(b); }
    return li;
  }));
}
export function setupRender() {
  // 表に出ていない入力済みのデータを消す
  $("msgs").addEventListener("click", (e) => {
    if (!e.target.closest("[data-purge]")) return;
    const live = new Set([...state.attrs.map((a) => a.id), ...model.measures.map((c) => c.id)]);
    const n = dataCount(state, (k) => !live.has(k));
    pushHistory();
    purge(state, (k) => !live.has(k));
    refresh();
    deletedToast(`表に出ていないデータ ${n} セルを削除しました`);
  });
}
// 別の表に切り替えたとき（新しく作る・読み込み・起動時）
//   newTable: 前の表の列の id・名前で覚えている設定（集計のまとめる列・絞り込み・グラフの軸、フォームの入力枠・表示する行属性、縦持ちで確認の絞り込み）を消す。
//             起動時は、前回の表と設定をそのまま開くので消さない
export function reset({ newTable = true } = {}) {
  state.project = cleanProject(state.project); state.tags = cleanTags(state.tags); state.period = readPeriod(state.period); // データの情報がない表（テストで直接入れた表など）にも空で入れる
  ui.focusedId = null; ui.sel = null; ui.selCond = null; ui.lastCell = null; ui.prevCols = null; ui.hiddenN = null;
  if (newTable) {
    Object.assign(sx, { group: null, filters: [], sel: null, step: 3, gx: null, gc: null });
    fm.slots = [null, null, null]; fm.show = null;
    lf.clear();
    savePrefs();
  }
  closeTypePop();
  syncForm();
  renderAll();
}
export let saveTimer = null;
// 描き直すたびに呼んでよい。入力が止まってから、前に書いたときと中身（保存した時刻を除く）が変わっていれば書く
export let savedBody = null;
export function scheduleSave() {
  if (TEST) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY);
}
export function saveNow() {
  const p = projectJson(), { savedAt, ...rest } = p, body = JSON.stringify(rest);
  if (body === savedBody) return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)); savedBody = body; showSaveState("saved"); }
  catch { showSaveState("error"); }
}
export const SAVE_STATE_TEXT = { saved: "自動保存済み", error: "自動保存できません" };
export function showSaveState(st) {
  const o = $("saveState");
  o.className = "savestate " + st;
  o.textContent = SAVE_STATE_TEXT[st];
}
