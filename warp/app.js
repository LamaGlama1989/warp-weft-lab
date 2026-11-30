/*
 * Warp Lab の入口（ES モジュール）。画面は warp/ui/、計算は warp/model/、両方のアプリで共通の部品は ../shared/。
 * ここでは、画面の部品の仕掛け（イベントの登録など）を元の順に行い、保存した表と設定を読んで始める。
 * 自動テスト（?test）は tests.js。テストは warp/ui/・warp/model/・../shared/ から、使う名前を直接 import する。
 */
import { $, LONG_TOAST_MS, toast } from "../shared/ui/dom.js";
import { emptyState, sampleState } from "./model/table.js";
import { newTable } from "./model/formats.js";
import { readGraphSettings } from "../shared/graph.js";
import { readStatSettings } from "../shared/stats.js";
import { OLD_STORAGE_KEYS, PREF_KEY, STORAGE_KEY, TEST, UNREADABLE_TOAST_MS, hooks, setState, setStore, setupHistory, updateUndoButtons } from "./ui/core.js";
import { setupAttrs, setupBackspace } from "./ui/side.js";
import { setupBands } from "./ui/bands.js";
import { setupChoice, setupTypePop } from "./ui/typepop.js";
import { setupCells, setupGrid, setupRecord } from "./ui/grid.js";
import { setupLong } from "./ui/longview.js";
import { loadFixed, loadProject, loadedMsg, renderStoreName, setupFiles } from "./ui/files.js";
import { loadDbs, setupBulk, setupDb, site } from "./ui/dblink.js";
import { SLOT_N, fm, isPhone, setMode, setupForm, syncModeUi } from "./ui/form.js";
import { connectShared, gw, sx } from "./ui/analysis.js";
import { setupImport } from "./ui/importer.js";
import { reset, setupRender } from "./ui/render.js";
import { applySideWidth, renderTplList, restoreSideWidth, setupToolbar } from "./ui/toolbar.js";
import { setupMeta } from "./ui/meta.js";
import { connectStore } from "../shared/ui/storepick.js";

// 画面の部品の仕掛け（イベントの登録など）。登録の順で動きが変わることがあるので、分ける前の順のまま
setupAttrs();
setupBands();
setupTypePop();
setupChoice();
setupGrid();
setupRecord();
setupCells();
setupLong();
setupFiles();
setupDb();
setupBulk();
setupHistory();
setupForm();
setupImport();
setupRender();
setupToolbar();
setupMeta();
setupBackspace();

/* ---------- 起動 ---------- */
(async function init() {
  // 保管庫を開く（覚えたフォルダか、選ぶ画面。テストはブラウザの仮のフォルダ）。開けなければ、組織の設定なし・サーバーなしで動く
  try { setStore(await connectStore({ test: TEST })); } catch (e) { setTimeout(() => toast(e.message, UNREADABLE_TOAST_MS)); }
  renderStoreName();
  await connectShared(); // 組織の設定と、集計・グラフの共通の部品
  let restored = false, unreadable = null;
  if (!TEST) try { for (const k of OLD_STORAGE_KEYS) localStorage.removeItem(k); } catch {}
  try {
    const raw = TEST ? null : localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try { loadProject(JSON.parse(raw)); restored = true; }
      catch {
        // 読めない保存データ（新しい版で保存した・壊れているなど）は、白紙で上書きする前に別の名前で残し、ファイルにも保存できるようにする
        unreadable = raw;
        try { localStorage.setItem(STORAGE_KEY + "-unreadable", raw); } catch {}
      }
    }
  } catch {}
  try {
    const pref = TEST ? {} : JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    if (pref.showGuides === false) $("showGuides").checked = false;
    if (pref.sideClosed) document.body.classList.add("side-closed");
    if (Number.isFinite(pref.sideW)) restoreSideWidth(pref.sideW);
    if (Array.isArray(pref.slots)) fm.slots = [0, 1, 2].map((i) => typeof pref.slots[i] === "string" ? pref.slots[i] : null);
    if (Number.isInteger(pref.cur) && pref.cur >= 0 && pref.cur < SLOT_N) fm.cur = pref.cur;
    if (Array.isArray(pref.show)) fm.show = pref.show.map(String);
    fm.onlyTodo = !!pref.onlyTodo;
    fm.startMode = ["form", "stats", "graph"].includes(pref.mode) ? pref.mode : null;
    if (pref.inputMode === "form") fm.inputMode = "form";
    readGraphSettings(pref.gw, gw);
    readStatSettings(pref.stats, sx);
  } catch {}
  applySideWidth();
  if (isPhone()) document.body.classList.add("side-closed"); // スマホではサイドバーを閉じて始める
  $("tgOnlyTodo").checked = fm.onlyTodo;
  if (!restored) setState(newTable(TEST ? sampleState() : emptyState())); // テストは入力済みの表で始める
  document.body.classList.toggle("guides", $("showGuides").checked);
  syncModeUi();
  updateUndoButtons();
  reset({ newTable: !restored });
  if (fm.startMode) setMode(fm.startMode);
  if (unreadable) toast("前回の内容を読み込めなかったため、白紙の表で始めました。前回の内容はファイルに保存できます", UNREADABLE_TOAST_MS,
    { label: "ファイルに保存", run: () => hooks.download("unreadable_backup.json", unreadable, "application/json") });
  else if (loadFixed.n) toast(loadedMsg().replace("読み込みました", "前回の内容を開きました"), LONG_TOAST_MS);
  renderTplList();
  if (site.dbs.length) loadDbs();
  if (TEST) import("./tests.js");
})();
