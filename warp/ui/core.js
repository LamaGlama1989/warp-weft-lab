/*
 * Warp Lab の画面：状態（表・解析結果・元に戻す／やり直しの履歴）と、画面全体の定数・小さな道具。表を差し替えるときは setState などを使う（ほかのモジュールからは、import した変数に代入できないため）。
 */
/*
 * データモデル
 *   state.attrs    : 行属性 [{ id, label, side: "left" | "right", type, options }]。表の左端／右端に並ぶ（左端の並び → 右端の並びの順）。
 *                    その行の全レコードに列としてコピーされる。
 *   state.items    : 項目（何を測ったか） [{ id, name, unit, type, options, db, ref }]
 *                      db・ref：連携する外部の DB の id と、その DB の ID（「外部の DB との連携」の節）
 *   state.conds    : 条件（どんな条件で測ったか） [{ id, name, show, values: [{ id, text, ref }], target, h, db }]
 *                      show   : 表の見出しに条件の名前の段も出すか
 *                      target : "all"（すべての項目）か、掛かっている項目の id の配列
 *                      h      : 色相（帯・見出しの色）
 *                    反復も、ほかと同じ1つの条件として作る。空の値は無視する（編集欄を閉じたときに消す）
 *   state.order    : 表の見出しの段の順（上 → 下）。条件の id と、項目の段を表す ITEM が並ぶ
 *   state.excluded : 測らない組み合わせ（列のキー）
 *   state.rows     : [{ [列のキー or 行属性の id]: 入力値 }]
 *
 * 表の列は、項目 × その項目に掛かる条件の値の直積。列のキーは「項目id|条件id:値id,…」（条件の並びは state.conds の順）。
 * id で作るので、名前を変えても入力済みのデータは列に付いたまま。
 * 条件を掛ける・外すと列のキーが変わる。そのときは「なかった条件は先頭の値」とみなして、データを新しい列へ移す（adoptMoved）。
 * 移せなかったデータは消さずに残し（表には出ない）、帯や値を戻すと再び表示される。
 *
 * 再描画の入口は3つ
 *   renderAll    : 構造が変わったとき（サイドバーの一覧も作り直す）
 *   refresh      : 名前・行数など中身が変わったとき（解析し直して表とメッセージを描き直す）
 *   cellsChanged : データセルの値だけが変わったとき（入力中の欄を作り直さない）
 */
import { $, LONG_TOAST_MS, TOAST_MS, download, toast } from "../../shared/ui/dom.js";
import { allColumns, attrLoc, colSnap, moveColumnData, newUuid, trimAll } from "../model/table.js";
import { focusNode } from "./side.js";
import { fm } from "./form.js";
import { buildModel, renderAll, scheduleSave } from "./render.js";
import { syncForm } from "./toolbar.js";

/* ---------- 定数・小さな道具 ---------- */
// Weft Lab と同じオリジンで動くので、キーに「warp:」を付けて分ける
export const STORAGE_KEY = "warp:table";
export const PREF_KEY = "warp:prefs";
// 前の名前で書いた自動保存（引き継がずに消す）：Warp Lab にする前と、「warp:」を付ける前
export const OLD_STORAGE_KEYS = ["multiheader-table-v2", "multiheader-table-v2-unreadable", "multiheader-table-prefs",
                          "warp-lab-table", "warp-lab-table-unreadable", "warp-lab-prefs"];
// 自動テスト（index.html?test、または tests.html から開く）。保存した表と設定を読まず、書きもしない。起動後に tests.js を読み込む
export const TEST = new URLSearchParams(location.search).has("test");
export const HISTORY_MAX = 200;        // 元に戻せる回数
export const SAVE_DELAY = 300;         // ms：入力が止まってからブラウザに自動保存するまで
export const LONG_PREVIEW_MAX = 2000;  // 縦持ちタブに表示するレコード数の上限
export const UNREADABLE_TOAST_MS = 20000; // ふつうの通知と長い通知の時間（TOAST_MS・LONG_TOAST_MS）は共通の部品（../shared/ui/dom.js）
export const ARM_TIMEOUT = 3000;       // ms：Backspace の削除予告が自動で消えるまで
export const BS_PAUSE = 500;           // ms：これより短い間隔の Backspace は「連打の続き」とみなす
// ファイルの保存（テストでは差し替えて、保存したものを確かめる）
export const hooks = { download };
/* ---------- 状態 ---------- */
export let state = null;                // 保存される中身（起動時に読み込むか白紙の表を入れる）
export let model = null;                // state から毎回計算する解析結果（buildModel）
export let undoStack = [], redoStack = [];
// 表をまるごと差し替える（履歴も空にする。テストで使う）
export function replaceState(st) { state = st; undoStack = []; redoStack = []; lastSnap = null; }
/* データセットの id（state.id）：アップロードのときに振り（ensureDatasetId）、読み込んだ表では引き継ぐ。新しく作った表は "" で始める。
 * 配った作業ファイルから複数の人がアップロードしたときに同じ id にならないよう、作った時点では振らない。
 * id は元に戻すの対象にしない：同じ表（state.key が同じ）の履歴すべてに、振った id を書き込む。
 * state.key は表を作った・読み込んだときに付ける印で、ファイルには保存しない（履歴の中で「同じ表」を見分けるだけ） */
export function ensureDatasetId() {
  if (state.id) return state.id;
  state.id = newUuid();
  for (const s of [...undoStack, ...redoStack]) if (s.key === state.key) s.id = state.id;
  scheduleSave();
  return state.id;
}
// 画面だけが覚えていること（保存しない）
export const ui = {
  focusedId: null,               // サイドバーで選択中の行属性の id
  edit: newEdit(),               // 行属性の名前欄の編集中の情報
  kedit: { k: null, dirty: false }, // 項目・条件の欄の編集中の情報（k はその欄の data-k）
  selCond: null,                 // 編集欄を開いている条件の id
  cellDirty: false,              // 今のデータセルの編集で履歴を積んだか
  sel: null,                     // 表の範囲選択（範囲選択の処理のコメントを参照）
  lastCell: null,                // 最後にフォーカスしたデータセル [行, 列]
  prevCols: null,                // 直前の列の一覧（列のキーが変わったときにデータを移すため。adoptMoved）
  hiddenN: null,                 // 直前の「表に出ていない入力済みデータ」のセル数
};
// 行属性の名前欄の編集（フォーカスしてから離れるまで）。1回の編集は1回の元に戻すで戻る
export function newEdit(id = null, startLabel = "") { return { id, startLabel, dirty: false }; }
export function adoptMoved() {
  const prev = ui.prevCols, now = colSnap(state, allColumns(state));
  ui.prevCols = now;
  if (prev) moveColumnData(state, prev, now);
}
export function trimNow() { const f = trimAll(state); if (f.n) toast(f.msg); }
/* ---------- 履歴 ---------- */
/* 履歴の1件：構造（meta）と、行ごとの JSON（rows）。
 * 直前の履歴と同じ中身の行・構造は、その文字列をそのまま使い回す。変えた行の分だけ新しく覚えるので、
 * 行が多い表でも、履歴（最大 HISTORY_MAX 件）が表全体の写しの数だけメモリを使わない */
export let lastSnap = null;
export function snapshot() {
  const meta = JSON.stringify({ title: state.title, project: state.project, tags: state.tags, period: state.period, attrs: state.attrs, items: state.items, conds: state.conds, order: state.order, excluded: state.excluded });
  const prev = new Map((lastSnap?.rows || []).map((s) => [s, s]));
  const rows = state.rows.map((r) => { const s = JSON.stringify(r); return prev.get(s) ?? s; });
  // id と key は構造（meta）に入れない（id は振ったあとで同じ表の履歴に書き込むため。ensureDatasetId）
  return lastSnap = { meta: meta === lastSnap?.meta ? lastSnap.meta : meta, rows, id: state.id || "", key: state.key };
}
export function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > HISTORY_MAX) undoStack.shift();
  redoStack = [];
  updateUndoButtons();
}
export function restore(s) {
  Object.assign(state, JSON.parse(s.meta), { rows: s.rows.map((r) => JSON.parse(r)), id: s.id, key: s.key });
  ui.edit = newEdit();
  ui.kedit = { k: null, dirty: false };
  ui.cellDirty = false;
  ui.sel = null;
  ui.prevCols = null; // 戻した状態の列とデータはそろっているので、データを移さない
  ui.hiddenN = null;
  syncForm();
  renderAll();
  const id = ui.focusedId;
  if (id && attrLoc(state, id)) focusNode(id);
}
export function undo() { if (!undoStack.length) return; redoStack.push(snapshot()); restore(undoStack.pop()); updateUndoButtons(); }
export function redo() { if (!redoStack.length) return; undoStack.push(snapshot()); restore(redoStack.pop()); updateUndoButtons(); }
export function updateUndoButtons() { $("btnUndo").disabled = !undoStack.length; $("btnRedo").disabled = !redoStack.length; }
export function setupHistory() {
  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k !== "z" && k !== "y") return;
    // データセル・サイドバーの入力中もアプリ全体の履歴で戻す（入力欄ごとの undo と混ざらないように）
    if (e.target.matches("#tgQuery") || e.target.closest?.("#impDlg, #metaDlg")) return; // 取り込みの貼り付け欄・データの情報の欄などは、欄ごとの元に戻す
    // 元に戻すボタンのある入力の画面だけ。集計の画面では表のデータが見えないまま戻ってしまう。グラフの画面は Graphic Walker の中の元に戻すに任せる
    if (fm.mode !== "table" && fm.mode !== "form") return;
    e.preventDefault();
    (k === "y" || e.shiftKey) ? redo() : undo();
  });
}

// 表・解析結果・やり直しの履歴を差し替える（ほかのモジュールは import した変数に代入できないので、これを使う）
export function setState(st) { state = st; }
export function setModel(m) { model = m; }
export function setRedoStack(list) { redoStack = list; }
// 保管庫の窓口（../../shared/store/。起動のときに開く。開けなければ null で、組織の設定なし・サーバーなしで動く）
export let store = null;
export function setStore(s) { store = s; }
