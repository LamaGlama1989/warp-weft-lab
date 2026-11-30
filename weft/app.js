/*
 * Weft Lab の入口。画面は ui/（下の説明の部品ごとに分けている）。つなぐ処理は join.js、Weft ファイルは file.js、縦持ちデータの約束は shared/long.js にある。
 * データの画面（データセットの読み込み・名前と型のそろえ・縦持ちで確認・CSV）、Weft ファイルの保存・読み込み・自動保存。
 * 集計とグラフは、Warp Lab と共通の部品（../shared/stats.js・graph.js）に、つないだ表を渡して使う。
 * ノートブックは JupyterLite（lite/。組み立ては lite-src/）を iframe で出し、つなぎ方は notebook.js（weft_data.json・ノートブックの出し入れ）。
 * 外部の DB との連携（「DB と連携」のタブ）は dblink.js。連携する DB は組織の設定（../shared/site.js）から読み、設定がなければタブを出さない。
 */
import { fromWeftFile } from "./file.js";
import { createStore } from "./store.js";
import { loadSite } from "../shared/site.js";
import { connectStore } from "../shared/ui/storepick.js";
import { LONG_TOAST_MS, toast } from "../shared/ui/dom.js";
import { LEGACY_KEY, PREF_KEY, TEST, WORK_KEY, edit, hist, redo, refresh, setDirty, setNbKey, setSite, setWork, setupHistory, site, ui, undo, view,
         work, setStore, store } from "./ui/core.js";
import { GR, ST, gs, loadSettings, sx, syncSettings } from "./ui/analysis.js";
import { NB, setupNotebook } from "./ui/nbview.js";
import { renderLong, renderSub, setupViews } from "./ui/views.js";
import { addFiles, openServer, renderServerBtns, setupDatasets } from "./ui/datasets.js";
import { setupAlign } from "./ui/align.js";
import { loadDbs, setupDb, useSite } from "./ui/dbview.js";
import { setupExport, setupFiles } from "./ui/files.js";
import { setSaveStore, setupPersist, showSaveState, saveStore } from "./ui/persist.js";
import { setMode, setupToolbar } from "./ui/toolbar.js";

// 画面の部品の仕掛け（イベントの登録など）。登録の順で動きが変わることがあるので、分ける前の順のまま
setupHistory();
setupNotebook();
setupViews();
setupDatasets();
setupAlign();
setupDb();
setupExport();
setupFiles();
setupPersist();
setupToolbar();

/* ---------- 起動 ---------- */
(async function init() {
  // 保管庫を開く（覚えたフォルダか、選ぶ画面。テストはブラウザの仮のフォルダ）。開けなければ、組織の設定なし・サーバーなしで動く
  try { setStore(await connectStore({ test: TEST })); } catch (e) { setTimeout(() => toast(e.message, LONG_TOAST_MS)); }
  if (!TEST && store) try { setSite(await loadSite(store)); } catch (e) { setTimeout(() => toast("組織の設定を読めませんでした：" + e.message, LONG_TOAST_MS)); }
  if (!TEST) {
    setSaveStore(await createStore());
    try {
      let s = await saveStore.get(WORK_KEY), legacy = false;
      // 前の版の自動保存（localStorage）があれば、読んで IndexedDB に移す
      if (s === undefined) { const raw = localStorage.getItem(LEGACY_KEY); if (raw) { s = JSON.parse(raw); legacy = true; } }
      if (s) { setWork(fromWeftFile(s.file)); setDirty(!!s.dirty); if (typeof s.nbKey === "string") setNbKey(s.nbKey); }
      loadSettings();
      if (legacy) { await saveStore.set(WORK_KEY, s); localStorage.removeItem(LEGACY_KEY); }
    } catch (e) { console.error(e); toast("前回の作業を読めなかったので、空の作業で始めます", LONG_TOAST_MS); }
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
      if (["names", "types", "long", "db"].includes(p.sub)) ui.sub = p.sub;
      if (typeof p.onlyPart === "boolean") ui.onlyPart = p.onlyPart;
      if (p.sideClosed) document.body.classList.add("side-closed");
    } catch {}
  }
  renderServerBtns();
  refresh();
  setMode("data");
  showSaveState("saved");
  if (site.dbs.length) loadDbs();
  if (TEST) (await import("./tests.js")).run();
})();

// テストから画面の状態を見られるように（テストのときだけ）
if (TEST) window.__weft = { get work() { return work; }, set work(w) { setWork(w); }, refresh, get view() { return view; }, ui, useSite, renderSub, addFiles, openServer, ST, GR, NB, sx, gs, setMode, syncSettings, loadSettings, edit, undo, redo, hist, renderLong };
