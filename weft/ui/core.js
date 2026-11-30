/*
 * Weft Lab の画面：状態（作業・計算結果・組織の設定）と、計算し直して描く流れ（refresh・changed）、データの画面の元に戻す・やり直し。作業を差し替えるときは setWork などを使う（ほかのモジュールは import した変数に代入できないため）。
 */
import { joinData, nameTable, pendingCounts, typeTable } from "../join.js";
import { emptyWork } from "../file.js";
import { plainSite, readDb } from "../../shared/site.js";
import { attachDb } from "../dblink.js";
import { $, safeName, toast } from "../../shared/ui/dom.js";
import { GR, ST } from "./analysis.js";
import { NB } from "./nbview.js";
import { renderBadges, renderSide, renderSub } from "./views.js";
import { scheduleSave } from "./persist.js";

/* ---------- 定数・状態 ---------- */
// 自動テスト（?test）。ブラウザに保存した作業を読まず、書きもしない。起動後に tests.js を読み込む
export const TEST = new URLSearchParams(location.search).has("test");
// Warp Lab と同じオリジンで動くので、キーに「weft:」を付けて分ける
// 作業の自動保存は IndexedDB（store.js）の WORK_KEY。前の版は localStorage の LEGACY_KEY に置いていた（起動のときに移す）。画面の設定は localStorage
export const WORK_KEY = "work", LEGACY_KEY = "weft:work", PREF_KEY = "weft:prefs";
export const SAVE_DELAY = 400, LONG_PREVIEW = 500, VALS_FOLD = 30;
// データセットの色（一覧・名前の表・縦持ちの表で同じ色）。足りなければ繰り返す
export const DS_COLORS = ["#3e63dd", "#d6409f", "#12a594", "#e5484d", "#8e4ec6", "#ad7f58", "#0090ff", "#30a46c"];
export let work = emptyWork();
export let dirty = false; // 最後に保存・読み込みしてから変えたか（入れ替える前に確かめる）
// 今の作業の印。作業を入れ替えるたびに変える。JupyterLite に入っているノートブックがどの作業のものかを見分ける（自動保存に入れる）
export const newKey = () => crypto.randomUUID();
export let nbKey = newKey();
export const ui = { mode: "data", sub: "names", onlyPart: true, openVals: new Set(), // openVals：値を開いて並べている列（たたむのは値の種類が多い列）
             lf: { ds: "", item: "", col: "", val: "", state: "" } };          // lf：縦持ちで確認の絞り込み（画面だけ。保存しない）
export let view = null;   // work から毎回計算する（つないだ結果・名前の表・型の表・印の数・DB との連携の様子）
export let site = plainSite();                  // 組織の設定（起動のときに読む）
export const dbData = {}, dbState = {};         // DB の id → 読んだ DB（readDb の形）／読んでいる・読めなかった理由
export const fmt = (n) => Number(n).toLocaleString("ja-JP");
// データセットの色は、並べ替えても変わらないように id に結び付ける（初めて出てきた順に割り当てる）
export const colorOf = new Map();
export function dsColor(i) {
  const id = work.datasets[i]?.id ?? i;
  if (!colorOf.has(id)) colorOf.set(id, colorOf.size);
  return DS_COLORS[colorOf.get(id) % DS_COLORS.length];
}
export const fileBase = () => safeName(work.title, "weft");
/* ---------- 計算と描画 ---------- */
export function compute() {
  // つないだ表に、外部の DB の情報を横に付ける（j0 は付ける前）
  const j0 = joinData(work.datasets, work.align), L = attachDb(j0, site, work.link, dbData);
  view = { j: L.j, j0, link: L.report, names: nameTable(work.datasets, work.align), types: typeTable(work.datasets, work.align), pending: pendingCounts(work.datasets, work.align) };
}
// 中身が変わったとき：計算し直して描き、自動保存する
export function changed() { dirty = true; refresh(); scheduleSave(); NB.writeData(); }
export function refresh() {
  compute();
  renderUndo();
  $("title").value = work.title;
  renderSide();
  renderBadges();
  renderSub();
  if (ui.mode === "stats") ST.render();
  else if (ui.mode === "graph") GR.render();
}
/* ---------- 元に戻す・やり直し（データの画面の操作だけ） ----------
 * 対象：データセットを加える・外す・使う／使わない・並べ替え、名前と型のそろえ。作業の名前・集計・グラフ・ノートブックは対象にしない。
 * 履歴はこの画面を開いているあいだだけ（自動保存・Weft ファイルには入れない）。作業を入れ替えたら消す。
 * 写しはデータセットの並びと「使う」の印、そろえ方、DB との連携の設定だけ（データセットの中身は書き換えないので、同じものを指しておく） */
export const HISTORY_MAX = 100;
export const hist = { undo: [], redo: [] };
export const snap = (label) => ({ label, ds: work.datasets.map((d) => [d, d.on !== false]), align: JSON.parse(JSON.stringify(work.align)), link: JSON.parse(JSON.stringify(work.link)) });
export function restore(s) {
  work.datasets = s.ds.map(([d, on]) => { d.on = on; return d; });
  work.align = JSON.parse(JSON.stringify(s.align));
  work.link = JSON.parse(JSON.stringify(s.link));
}
// データの画面の操作はすべてここを通す。fn が false を返すか、エラーを投げたら、履歴に残さない
export const sameSnap = (a, b) => a.ds.length === b.ds.length && a.ds.every(([d, on], i) => d === b.ds[i][0] && on === b.ds[i][1]) &&
  JSON.stringify(a.align) === JSON.stringify(b.align) && JSON.stringify(a.link) === JSON.stringify(b.link);
export function edit(label, fn) {
  const s = snap(label);
  if (fn() === false || sameSnap(s, snap(label))) return false; // 何も変わらなければ、履歴に残さない
  hist.undo.push(s);
  if (hist.undo.length > HISTORY_MAX) hist.undo.shift();
  hist.redo.length = 0;
  changed();
  return true;
}
export function stepHistory(from, to, verb) {
  const s = from.pop();
  if (!s) return;
  to.push(snap(s.label));
  restore(s);
  changed();
  toast(`${verb}：${s.label}`);
}
export const undo = () => stepHistory(hist.undo, hist.redo, "元に戻しました");
export const redo = () => stepHistory(hist.redo, hist.undo, "やり直しました");
export function clearHistory() { hist.undo.length = 0; hist.redo.length = 0; }
export function renderUndo() {
  const u = hist.undo.at(-1), r = hist.redo.at(-1);
  $("btnUndo").disabled = !u;
  $("btnRedo").disabled = !r;
  $("btnUndo").title = u ? `元に戻す：${u.label} (Ctrl+Z)` : "元に戻す (Ctrl+Z)";
  $("btnRedo").title = r ? `やり直し：${r.label} (Ctrl+Y)` : "やり直し (Ctrl+Y)";
}
export function setupHistory() {
  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);
  // キーは、データの画面を出しているときだけ。文字を入れている欄では、その欄の元に戻すを使う
  document.addEventListener("keydown", (e) => {
    if (ui.mode !== "data" || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.target.closest?.("input[type=text], textarea, [contenteditable]")) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
  });
}

// 作業・保存の印・ノートブックの印・組織の設定を差し替える（ほかのモジュールは import した変数に代入できないので、これを使う）
export function setWork(w) { work = w; }
export function setDirty(d) { dirty = d; }
export function setNbKey(k) { nbKey = k; }
export function setSite(s) { site = s; }
// 保管庫の窓口（../../shared/store/。起動のときに開く。開けなければ null で、組織の設定なし・サーバーなしで動く）
export let store = null;
export function setStore(s) { store = s; }
