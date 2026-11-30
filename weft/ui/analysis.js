/*
 * Weft Lab の画面：集計とグラフの画面（Warp Lab と共通の部品 ../shared/stats.js・graph.js に、つないだ表を渡す）。
 */
import { ITEM_COL } from "../../shared/long.js";
import { createStats, newStatSettings, readStatSettings, statSettingsToSave } from "../../shared/stats.js";
import { createGraph, newGraphSettings, readGraphSettings } from "../../shared/graph.js";
import { $, download, toast } from "../../shared/ui/dom.js";
import { fileBase, setDirty, ui, view, work } from "./core.js";
import { scheduleSave } from "./persist.js";

/* ---------- 集計・グラフ（Warp Lab と共通の部品） ----------
 * 渡すのは、つないだ表（データセット・行番号・分類の列・項目・値・単位・型）。部品は列の名前で役割を見分け、
 * 「データセット」の列があれば、行を「データセット＋行番号」で区別する。項目は「項目と単位」の組でまとめる。
 * 設定（sx・gs）は Weft ファイルに入れる（syncSettings で work に写す） */
export const sx = newStatSettings(), gs = newGraphSettings();
// 外部の DB の ID の列と、項目ごとに決まる列（項目の ID から付けた列）は、集計の分類に使わない（role: key）
export const joinedLong = () => ({ columns: view.j.header.map((name) => ({ name, ...(view.j.keyCols.includes(name) || view.j.follow[name] === ITEM_COL ? { role: "key" } : {}) })), rows: view.j.rows });
export function settingsChanged() { setDirty(true); scheduleSave(); }
export const ST = createStats({
  getLong: joinedLong, sx, onChange: settingsChanged, fileBase: () => fileBase(), download, toast: (m) => toast(m),
  els: { side: $("statSide"), group: $("stGroup"), groupCount: $("stGroupCount"), stats: $("stStats"), graphSec: $("stGraphSec"), graph: $("stGraph"), filter: $("stFilter"), view: $("statView") },
  emptyText: { noItems: "集計する項目がありません。<br>データの画面で、データセットを加えてください。", noValues: "値の入った行がありません。" },
});
export const GR = createGraph({
  getLong: joinedLong, gs, isActive: () => ui.mode === "graph", onChange: settingsChanged,
  title: () => work.title.trim(), fileBase: () => fileBase(), download, toast: (m) => toast(m), generator: "Weft Lab",
  els: { shape: $("gwShape"), note: $("gwNote"), status: $("gwStatus"), exportBtn: $("gwExport"), mount: $("gwMount") },
  emptyText: "値の入った行がありません。データの画面で、データセットを加えてください",
});
// work（Weft ファイルの中身）の設定を、画面の設定に読み込む（作業を開いた・入れ替えたとき）
export function loadSettings() {
  Object.assign(sx, newStatSettings());
  readStatSettings(work.stats, sx);
  Object.assign(gs, newGraphSettings());
  readGraphSettings(work.graph, gs);
}
// 画面の設定を work に写す（保存の前）。作りかけのグラフも写す
export function syncSettings() {
  GR.keep();
  work.stats = statSettingsToSave(sx);
  work.graph = { shape: gs.shape, charts: gs.charts };
}
