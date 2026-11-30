/*
 * Weft Lab の画面：CSV の書き出しとコピー、Weft ファイルの保存・読み込み、ファイルを画面に落としたとき。
 */
import { toCsv, toTsv } from "../../shared/long.js";
import { WEFT_EXT, emptyWork, fromWeftFile, toWeftFile } from "../file.js";
import { $, LONG_TOAST_MS, download, toast } from "../../shared/ui/dom.js";
import { clearHistory, colorOf, dirty, fileBase, newKey, refresh, setDirty, setNbKey, setWork, view, work } from "./core.js";
import { GR, loadSettings, syncSettings } from "./analysis.js";
import { NB } from "./nbview.js";
import { readJsonFile } from "./datasets.js";
import { scheduleSave } from "./persist.js";
import { closeMenus } from "./toolbar.js";

export function setupExport() {
  /* ---------- 書き出し ---------- */
  $("btnCsv").addEventListener("click", () => download(`${fileBase()}_long.csv`, toCsv(view.j.header, view.j.rows), "text/csv;charset=utf-8"));
  $("btnCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(toTsv(view.j.header, view.j.rows)); toast("表をコピーしました（表計算ソフトに貼り付けられます）"); }
    catch { toast("コピーできませんでした"); }
  });
}
export function setupFiles() {
  /* ---------- Weft ファイル ---------- */
  $("btnSave").addEventListener("click", async () => {
    syncSettings();
    await NB.flush(); // JupyterLite で保存していないノートブックの編集も、保存してから入れる
    download(`${fileBase()}${WEFT_EXT}`, JSON.stringify(toWeftFile(work)), "application/json");
    setDirty(false);
    toast("Weft ファイルを保存しました（「読み込む → Weft ファイルから」で続きから作業できます）");
  });
  $("fileWeft").addEventListener("change", async (e) => { closeMenus(); if (e.target.files[0]) await openWeft(e.target.files[0], false); e.target.value = ""; });
  $("fileRecipe").addEventListener("change", async (e) => { closeMenus(); if (e.target.files[0]) await openWeft(e.target.files[0], true); e.target.value = ""; });
  $("btnNew").addEventListener("click", async () => { closeMenus(); await NB.flush(); if (mayReplace()) replaceWork(emptyWork(), "空の作業から始めました"); });
  $("title").addEventListener("input", () => { work.title = $("title").value; setDirty(true); scheduleSave(); });
  document.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; dragDepth++; $("bigDrop").hidden = false; });
  document.addEventListener("dragleave", (e) => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $("bigDrop").hidden = true; } });
  document.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  document.addEventListener("drop", async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0; $("bigDrop").hidden = true;
    const files = [...e.dataTransfer.files], weft = files.filter((f) => f.name.toLowerCase().endsWith(WEFT_EXT));
    if (weft.length) await openWeft(weft[0], false);
    if (files.some((f) => !f.name.toLowerCase().endsWith(WEFT_EXT)))
      toast("画面に落として開けるのは Weft ファイル（.weft）だけです。データセットは「読み込む → サーバーから」で加えてください", LONG_TOAST_MS);
  });
}
// 今の作業を入れ替えてよいか。保存していない変更があるときだけ聞く
export const mayReplace = () => !dirty || (!work.datasets.length && !work.notebooks.length) || confirm("今の作業を閉じます。保存していない変更は、ファイルには残りません。続けますか？");
export function replaceWork(w, msg) {
  GR.forget(); // 作りかけのグラフは前の作業のものなので、写さずに外す
  setWork(w);
  clearHistory(); // 元に戻すは、作業ごと
  colorOf.clear();
  setNbKey(newKey()); // JupyterLite のノートブックも、この作業のものに入れ替える
  loadSettings();
  setDirty(false);
  refresh();
  scheduleSave();
  NB.replace().catch(console.error);
  toast(msg);
}
export async function openWeft(f, recipeOnly) {
  try {
    const w = fromWeftFile(await readJsonFile(f), { recipeOnly });
    await NB.flush(); // JupyterLite で保存していない編集も、変更として数えてから聞く
    if (!mayReplace()) return;
    if (recipeOnly) w.title = "";
    replaceWork(w, recipeOnly ? `「${f.name}」のデータセットとそろえ方から始めました` : `「${f.name}」を開きました`);
  } catch (e) { toast(`${f.name}：${e.message}`, LONG_TOAST_MS); }
}
// 画面に落とす：.weft は開く（アップロード用のファイルは加えない。データセットはサーバーから）
export let dragDepth = 0;
export const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
