/*
 * Weft Lab の画面：画面の切り替えとメニュー。
 */
import { $ } from "../../shared/ui/dom.js";
import { TEST, ui } from "./core.js";
import { GR, ST } from "./analysis.js";
import { NB } from "./nbview.js";
import { fitLongScroll, renderSub } from "./views.js";
import { savePrefs } from "./persist.js";

/* ---------- 画面の切り替え・メニュー・お知らせ ---------- */
export function setMode(m) {
  ui.mode = m;
  document.querySelectorAll(".modeseg button").forEach((b) => { b.classList.toggle("on", b.dataset.mode === m); b.setAttribute("aria-selected", b.dataset.mode === m); });
  document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("on", s.id === "s-" + m));
  // サイドバーは画面ごと（データ：データセットの一覧、集計：集計の設定、グラフ・ノートブック：なし。app.css の body.mode-…）
  for (const k of ["data", "stats", "graph", "nb"]) document.body.classList.toggle("mode-" + k, k === m);
  if (m !== "graph") GR.keep();
  closeMenus();
  if (m === "stats") ST.render();
  else if (m === "graph") GR.render();
  else if (m === "nb" && !TEST) NB.open();
}
export function setupToolbar() {
  document.querySelectorAll(".modeseg button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll(".subbar .ptabs button").forEach((b) => b.addEventListener("click", () => { ui.sub = b.dataset.sub; savePrefs(); renderSub(); }));
  document.querySelectorAll("[data-menu]").forEach((b) => b.addEventListener("click", (e) => {
    e.stopPropagation();
    const m = $(b.dataset.menu);
    closeMenus(m);
    m.hidden = !m.hidden;
    b.setAttribute("aria-expanded", !m.hidden);
  }));
  document.addEventListener("click", (e) => { if (!e.target.closest(".hmenu")) closeMenus(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenus(); });
  $("btnSidebar").addEventListener("click", () => { document.body.classList.toggle("side-closed"); savePrefs(); fitLongScroll(); });
}
export function closeMenus(except) {
  document.querySelectorAll(".hpop").forEach((p) => { if (p !== except) p.hidden = true; });
  document.querySelectorAll("[data-menu]").forEach((b) => b.setAttribute("aria-expanded", !$(b.dataset.menu).hidden));
}
