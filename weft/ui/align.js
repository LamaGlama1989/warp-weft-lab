/*
 * Weft Lab の画面：名前と型のそろえ方の入力。
 */
import { itemKey, setAlign } from "../join.js";
import { $, toast } from "../../shared/ui/dom.js";
import { edit, ui, view, work } from "./core.js";
import { renderNames } from "./views.js";
import { savePrefs } from "./persist.js";

export function setupAlign() {
  /* ---------- そろえる ---------- */
  $("v-names").addEventListener("change", (e) => {
    const inp = e.target;
    if (inp.id === "onlyPart") { ui.onlyPart = inp.checked; savePrefs(); renderNames(); return; }
    if (!inp.dataset.kind) return;
    const what = { cols: "列の名前", items: "項目", values: "列の値" }[inp.dataset.kind];
    try { edit(`${what}「${inp.placeholder.replace(/（そのまま）$/, "")}」をそろえる`, () => { setAlign(work.align, inp.dataset.kind, inp.dataset.key, inp.value); }); }
    catch (err) { toast(err.message); inp.value = work.align[inp.dataset.kind][inp.dataset.key] || ""; }
  });
  $("v-names").addEventListener("click", (e) => {
    const c = e.target.closest("[data-fold]")?.dataset.fold;
    if (c == null) return;
    if (ui.openVals.has(c)) ui.openVals.delete(c); else ui.openVals.add(c);
    renderNames();
  });
  // Enter で確定して次の欄へ
  $("v-names").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !e.target.dataset.kind) return;
    const all = [...document.querySelectorAll("#v-names input[data-kind]")], k = all.indexOf(e.target);
    e.target.blur();
    const next = document.querySelectorAll("#v-names input[data-kind]")[k + 1];
    next?.focus();
  });
  $("v-types").addEventListener("change", (e) => {
    const key = e.target.dataset.type;
    if (key == null) return;
    edit(`「${e.target.getAttribute("aria-label").replace(/ の型$/, "")}」の型をそろえる`, () => { setAlign(work.align, "types", key, e.target.value); });
    const na = view.j.converted.filter((c) => itemKey(c.item, c.unit) === key).length;
    if (na) toast(`読めない値 ${na} 件を NA にしました（カードの下に出しています）`);
  });
}
