/*
 * Warp Lab の画面：ヘッダとツールバー（画面の切り替え・メニュー・新しく作る・サイドバーの幅）と通知。
 */
import { $, LONG_TOAST_MS, el, toast } from "../../shared/ui/dom.js";
import { clean, fixMsg } from "../model/values.js";
import { emptyState, fromTemplate, normalizeAttrs } from "../model/table.js";
import { LOCAL_FORMAT, newTable } from "../model/formats.js";
import { PREF_KEY, TEST, pushHistory, setState, state, undo, store } from "./core.js";
import { focusTarget } from "./side.js";
import { placeTypePop, pop } from "./typepop.js";
import { renderLong } from "./longview.js";
import { loadProject, onJsonFile } from "./files.js";
import { linkFromInput, site } from "./dblink.js";
import { closeMenus, fm, isPhone, openInput } from "./form.js";
import { gw, gwKeep, sx } from "./analysis.js";
import { reset } from "./render.js";
import { renderMetaChip } from "./meta.js";

/* ---------- ヘッダ・ツールバー ---------- */
// 表のタイトルは、ヘッダのデータの情報の欄に出す（変えるのはデータの情報のダイアログだけ）
export function syncForm() { renderMetaChip(); }
export function setupToolbar() {
  // サイドバーの欄は、欄を離れた（確定した）ときに前後の空白を取り除き、表記を整える（input を流し直して、各欄の処理で state に書く）
  $("structSide").addEventListener("change", (e) => {
    const t = e.target;
    if (!t.matches("input.lbl, input[data-k]")) return;
    const v = t.value, c = clean(v);
    if (c !== v) {
      t.value = c;
      t.dispatchEvent(new Event("input", { bubbles: true })); // ここで DB の名前と同じなら ID も付く（linkFromInput）
      toast(fixMsg([v]));
    } else linkFromInput(t);
  });
  (function () {
    const r = $("sideResizer");
    let startX = 0, startW = 0;
    r.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startX = e.clientX; startW = shownSideWidth();
      r.setPointerCapture(e.pointerId);
      document.body.classList.add("resizing");
    });
    r.addEventListener("pointermove", (e) => {
      if (r.hasPointerCapture(e.pointerId)) setSideWidth(startW + e.clientX - startX);
    });
    const end = (e) => {
      if (!r.hasPointerCapture(e.pointerId)) return;
      r.releasePointerCapture(e.pointerId);
      document.body.classList.remove("resizing");
      savePrefs();
    };
    r.addEventListener("pointerup", end);
    r.addEventListener("pointercancel", end);
    r.addEventListener("dblclick", () => { setSideWidth(SIDE_W_DEFAULT); savePrefs(); });
    r.addEventListener("keydown", (e) => {
      const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
      if (!d) return;
      e.preventDefault();
      setSideWidth(shownSideWidth() + d); savePrefs();
    });
    window.addEventListener("resize", applySideWidth);
  })();
  $("showGuides").addEventListener("change", () => {
    document.body.classList.toggle("guides", $("showGuides").checked);
    savePrefs();
  });
  $("btnSidebar").addEventListener("click", () => { document.body.classList.toggle("side-closed"); savePrefs(); });
  $("skipEmpty").addEventListener("change", renderLong);
  $("btnNew").addEventListener("click", () => {
    startTable(emptyState(), "白紙から作りました");
    focusTarget(state.attrs[0].id); // 上から順に、まず行属性の名前から
  });
  onJsonFile("fileTemplate", (obj) => startFromWorkFile(obj, "作業ファイルの形から、値が空の表を作りました", { keepMeta: true }));
}
export function savePrefs() {
  if (TEST) return;
  gwKeep();
  let prev = {};
  try { prev = JSON.parse(localStorage.getItem(PREF_KEY) || "{}"); } catch {}
  const prefs = { showGuides: $("showGuides").checked, sideW: sideWidth,
    // スマホではサイドバーを閉じて始めるので、開閉はパソコンでの状態だけを覚える
    sideClosed: isPhone() ? !!prev.sideClosed : document.body.classList.contains("side-closed"),
    mode: fm.mode, inputMode: fm.inputMode, slots: fm.slots, cur: fm.cur, show: fm.show, onlyTodo: fm.onlyTodo,
    stats: { view: sx.view, group: sx.group, stats: sx.stats, filters: sx.filters, gx: sx.gx, gc: sx.gc, center: sx.center, err: sx.err },
    gw: { shape: gw.shape, charts: gw.charts } };
  try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch {}
}
// 構造のサイドバーの幅。表の領域を最低 320px 残す。SIDE_W_MIN は、名前の欄が読める幅
export const SIDE_W_DEFAULT = 600, SIDE_W_MIN = 420;
export const sideMax = () => Math.max(SIDE_W_MIN, window.innerWidth - 320);
// 利用者が決めた幅（設定に覚える）。ウィンドウが狭いあいだは表示だけ縮め、覚えた幅は変えない（広げると元の幅に戻る）
export let sideWidth = SIDE_W_DEFAULT;
export const shownSideWidth = () => Math.min(sideWidth, sideMax());
export function applySideWidth() {
  document.querySelector("main").style.setProperty("--side-w", shownSideWidth() + "px");
  if (pop.id) placeTypePop();
}
// 覚えた幅に戻す（今のウィンドウに合わせて縮めない。表示は shownSideWidth で縮める）
export function restoreSideWidth(w) {
  sideWidth = Math.round(Math.max(SIDE_W_MIN, w));
  applySideWidth();
}
// ドラッグ・キー操作で幅を決める
export function setSideWidth(w) {
  sideWidth = Math.round(Math.min(sideMax(), Math.max(SIDE_W_MIN, w)));
  applySideWidth();
}
// 新しい表に入れ替える（白紙・テンプレート）。まず表の画面で構造を確かめる
export function startTable(st, msg) {
  pushHistory();
  setState(newTable(st)); // 作業ファイル・テンプレートから作っても、別のデータなので id は引き継がない
  normalizeAttrs(state);
  openInput("grid");
  reset();
  if (isPhone()) document.body.classList.remove("side-closed");
  toast(msg + "（元に戻す可）");
}
// 作業ファイル（LOCAL_FORMAT）の構造から、値が空の表を作る（「作業ファイル (.warp) から」と、組織のテンプレート）
export function startFromWorkFile(obj, msg, { keepMeta = false } = {}) {
  if (obj?.format !== LOCAL_FORMAT) throw new Error("「作業ファイルに保存」で保存したファイルを選んでください");
  const cur = state;
  try { loadProject(obj); } // 形を確かめるために一度読み、値は fromTemplate で捨てる
  catch (e) { setState(cur); throw e; }
  // 行の数は作業ファイルの rowCount を引き継ぐ（読むと最低1行になるので、rowCount がない・0 のときは既定の5行）
  const st = fromTemplate(state, obj.rowCount > 0 ? state.rows.length : 5, { keepMeta });
  setState(cur); // startTable の元に戻す履歴に、読む前の表を残す
  startTable(st, msg);
}
/* 「新しく作る」のテンプレートの一覧：組織のテンプレートを「テンプレートから」の見出しの下に並べる。なければ区切りの線ごと出さない。
 * テンプレートは、選んだときに作業ファイルを読む */
export function renderTplList() {
  const item = (name, note, run) => {
    const b = el("button", "", name);
    b.setAttribute("role", "menuitem");
    if (note) b.title = note;
    b.addEventListener("click", run);
    return b;
  };
  const head = (t) => el("div", "mhead", t);
  const own = site.templates.map((t, i) => {
    const b = item(t.name, t.note, async () => {
      closeMenus();
      try {
        if (!store) throw new Error("保管庫のフォルダにつながっていません");
        startFromWorkFile(await store.template({ id: t.id }), `テンプレート「${t.name}」から作りました`);
      } catch (e) { alert(`テンプレート「${t.name}」を開けませんでした: ${e.message}`); }
    });
    b.dataset.sitetpl = i;
    return b;
  });
  $("tplList").replaceChildren(...(own.length ? [el("hr"), head("テンプレートから"), ...own] : []));
}
/* ---------- 通知（toast は共通の部品） ---------- */
export const deletedToast = (msg) => toast(msg, LONG_TOAST_MS, { label: "元に戻す（Ctrl+Z）", run: undo });
