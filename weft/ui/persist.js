/*
 * Weft Lab の画面：ブラウザへの自動保存（今開いている作業1つ分。IndexedDB）と画面の設定。
 */
import { toWeftFile } from "../file.js";
import { $ } from "../../shared/ui/dom.js";
import { PREF_KEY, SAVE_DELAY, TEST, WORK_KEY, dirty, nbKey, ui, work } from "./core.js";
import { syncSettings } from "./analysis.js";

/* ---------- 自動保存（今開いている作業1つ分）・画面の設定 ----------
 * 作業は IndexedDB に置く（store.js。localStorage の 5MB ほどの上限に当たらないように）。書き込みは順につなぎ、前の書き込みを追い越さない */
export let saveStore = null; // 自動保存の置き場所（保管庫の窓口の store とは別）（起動のときに開く。テストのときは開かない）
export let saveTimer = null, saving = Promise.resolve();
export function scheduleSave() {
  if (TEST) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY);
}
export function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!saveStore) return;
  syncSettings();
  const value = { dirty, nbKey, file: toWeftFile(work) };
  saving = saving.then(() => saveStore.set(WORK_KEY, value))
    .then(() => showSaveState("saved"), (e) => { console.error(e); showSaveState("error"); });
}
export function setupPersist() {
  // タブを閉じる・隠すときに、待っている自動保存をすぐ始める（入力の直後に閉じても残るように）
  addEventListener("pagehide", () => { if (saveTimer) saveNow(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && saveTimer) saveNow(); });
}
export function showSaveState(st) {
  const el = $("saveState");
  el.textContent = st === "error" ? "自動保存できません" : "自動保存済み";
  el.classList.toggle("error", st === "error");
  el.title = st === "error" ? "ブラウザに保存できる大きさを超えました。「保存」で Weft ファイルとして残してください"
    : "今開いている作業（データセット・そろえ方など）をこのブラウザに自動保存しています。ファイルとして残すときは「保存」を使ってください";
}
export function savePrefs() {
  if (TEST) return;
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ sub: ui.sub, onlyPart: ui.onlyPart, sideClosed: document.body.classList.contains("side-closed") })); } catch {}
}
// 自動保存の置き場所を入れる（起動のとき）
export function setSaveStore(s) { saveStore = s; }
