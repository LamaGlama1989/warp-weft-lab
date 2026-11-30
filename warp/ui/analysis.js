/*
 * Warp Lab の画面：集計とグラフの画面（共通の部品 ../shared/stats.js・graph.js を、この画面に結び付ける）。
 */
import * as SITE from "../../shared/site.js";
import { createStats } from "../../shared/stats.js";
import { createGraph, gwData as gwDataOf } from "../../shared/graph.js";
import { $, LONG_TOAST_MS, toast } from "../../shared/ui/dom.js";
import { TEST, UNREADABLE_TOAST_MS, hooks, model, state, store } from "./core.js";
import { fileBase, longData } from "./longview.js";
import { setSite } from "./dblink.js";
import { fm } from "./form.js";
import { savePrefs } from "./toolbar.js";

/* ---------- 集計（縦持ちデータの記述統計） ----------
 * 処理と画面は共通の部品（../shared/stats.js。見た目は ../shared/stats.css）。ここでは、この画面の要素と設定に結び付けるだけ。
 * 下の名前は、テストからもそのまま使う */
// 集計の設定（画面の状態。ブラウザに残す。savePrefs）
export const sx = { view: "wide", group: null, stats: ["n", "mean", "sd"], filters: [], sel: null, step: 3, gx: null, gc: null, center: "mean", err: "sd" };
export let ST = null;  // 集計の画面に結び付けた部品（createStats）
export let sm = null;  // 直近の集計の結果
export const statModel = () => (sm = ST.model());
export const wideMatrix = () => ST.wideMatrix();
export const longMatrix = () => ST.longMatrix();
export const graphHtml = () => ST.graphHtml();
export function renderStats() {
  if (fm.mode !== "stats" || !model) return;
  ST.render();
  sm = ST.sm;
}
/* ---------- グラフの画面（Graphic Walker） ----------
 * 処理と画面は共通の部品（../shared/graph.js。見た目は ../shared/stats.css）。ここでは、この画面の要素と設定に結び付けるだけ */
// グラフの設定：渡すデータの形と、形ごとに作ったグラフ（ブラウザに残す。savePrefs）
export const gw = { shape: "wide", charts: { long: null, wide: null } };
export let GR = null;  // グラフの画面に結び付けた部品（createGraph）
export const gwData = (shape) => gwDataOf(longData(), shape);
export const gwKeep = () => GR?.keep();
export function renderGw() {
  if (fm.mode !== "graph" || !model) return;
  GR.render();
}
// 組織の設定を読み、共通の部品（集計・グラフ）をこの画面に結び付ける
export async function connectShared() {
  // 組織の設定（保管庫から読む。テストは設定なしで始め、テストの中で useSite で入れる）
  if (!TEST && store) try { setSite(await SITE.loadSite(store)); } catch (e) { setTimeout(() => toast("組織の設定を読めませんでした：" + e.message, UNREADABLE_TOAST_MS)); }
  ST = createStats({
    getLong: longData, sx, onChange: savePrefs, fileBase, download: (...a) => hooks.download(...a), toast: (m) => toast(m),
    els: { side: $("statSide"), group: $("stGroup"), groupCount: $("stGroupCount"), stats: $("stStats"), graphSec: $("stGraphSec"), graph: $("stGraph"), filter: $("stFilter"), view: $("statView") },
    emptyText: { noItems: "集計する項目がありません。<br>表の画面で、項目を追加してください。", noValues: "まだ値が入っていません。<br>表やフォームで値を入れると、ここに集計が出ます。" },
  });
  GR = createGraph({
    getLong: longData, gs: gw, isActive: () => fm.mode === "graph", onChange: savePrefs,
    title: () => state.title.trim(), fileBase, download: (...a) => hooks.download(...a), toast: (m) => toast(m, LONG_TOAST_MS), generator: "Warp Lab",
    els: { shape: $("gwShape"), note: $("gwNote"), status: $("gwStatus"), exportBtn: $("gwExport"), mount: $("gwMount") },
    emptyText: "まだ値が入っていません。表かフォームで値を入れると、ここでグラフを作れます",
  });
}
