/*
 * Weft Lab の画面：データセットを加える（サーバー＝保管庫から）・外す・並べ替える、保管庫のフォルダを選び直す。
 * アップロード用のファイルを手元から読む画面の入口は閉じた（VISION.md「ユーザーテストでのサーバー」）。addFiles は自動テストだけが使う。
 */
import { readUpload } from "../../shared/long.js";
import { moveItem } from "../join.js";
import { localDate } from "../../shared/store/rows.js";
import { pickStore } from "../../shared/ui/storepick.js";
import { openFinder } from "../../shared/finder.js";
import { $, LONG_TOAST_MS, toast } from "../../shared/ui/dom.js";
import { dbData, edit, site, work, store } from "./core.js";
import { closeMenus } from "./toolbar.js";

/* ---------- データセットを加える・外す ---------- */
export async function readJsonFile(f) {
  try { return JSON.parse(await f.text()); } catch { throw new Error("JSON として読めません"); }
}
// ファイルから加える（自動テストだけが使う。画面の入口は閉じた）
export const addFiles = (files) => addUploads(files.map((f) => ({ name: f.name, read: () => readJsonFile(f) })));
/* データセットを加える。srcs は [{ name: ファイルの名前, read: 中身（アップロード形式の JSON）を返す関数 }]。読めないものは理由を知らせて飛ばす */
export async function addUploads(srcs) {
  const added = [], errs = [];
  for (const f of srcs) {
    try {
      const d = readUpload(await f.read(), f.name);
      // 同じ id のデータセットを2つ読むと、同じ行が2回積まれる
      if ([...work.datasets, ...added].some((x) => x.id === d.id)) throw new Error(`同じ id（${d.id.slice(0, 8)}）のデータセットが既に一覧にあります`);
      added.push({ ...d, on: true });
    } catch (e) { errs.push(`${f.name}：${e.message}`); }
  }
  if (added.length) edit(added.length > 1 ? `データセットを ${added.length} 件加える` : `「${added[0].title || added[0].fileName}」を加える`, () => { work.datasets.push(...added); });
  if (errs.length) toast((added.length ? `${added.length} 件を加えました。` : "") + `読めなかったファイルがあります\n` + errs.join("\n"), LONG_TOAST_MS);
  else if (added.length) toast(`データセットを ${added.length} 件加えました（${added.map((d) => d.title || d.fileName).join("・")}）`);
}
/* サーバーから加える（VISION.md「サーバーからの取得」）。検索して選ぶダイアログは Warp Lab と共通の部品（../shared/finder.js）。
 * 保管庫につながっていなければ、選び直せるように知らせる。データセットの「ファイル名」の欄には、どの版かを入れる */
export function openServer() {
  closeMenus();
  if (!store) { noStore(); return null; }
  return openFinder({
    site, store, getDb: (id) => dbData[id] || null, multiple: true, opened: work.datasets.map((d) => d.id),
    onOpen: (picks) => addUploads(picks.map((p) => ({ name: `サーバー（${localDate(p.version.uploadedAt)} アップロード）`, read: () => p.obj }))),
  });
}
export function renderServerBtns() {
  for (const b of document.querySelectorAll("[data-server]")) {
    b.disabled = !store;
    b.title = store ? "サーバー（保管庫）にアップロードされたデータを探して加える（複数選べる）" : "保管庫のフォルダにつながっていません（「読み込む → 保管庫のフォルダ」で選ぶ）";
  }
  $("storeName").textContent = store ? store.name : "つながっていない";
}
/* 保管庫のフォルダ：つながっていないことを知らせる・選び直す（選び直したら、組織の設定から読み直すために開き直す） */
export const noStore = () => toast("保管庫のフォルダにつながっていません。「読み込む → 保管庫のフォルダ」で選んでください", LONG_TOAST_MS,
  { label: "フォルダを選ぶ", run: chooseStore });
export async function chooseStore() {
  closeMenus();
  if (await pickStore()) location.reload();
}
export function setupDatasets() {
  for (const id of ["btnServer", "btnServer2"]) $(id).addEventListener("click", openServer);
  $("btnStore").addEventListener("click", chooseStore);
  $("dsList").addEventListener("change", (e) => {
    const i = e.target.dataset.on;
    if (i == null) return;
    const d = work.datasets[+i];
    edit(`「${d.title || d.fileName}」を${e.target.checked ? "使う" : "使わない"}`, () => { d.on = e.target.checked; });
  });
  $("dsList").addEventListener("click", (e) => {
    const i = e.target.closest("[data-del]")?.dataset.del;
    if (i == null) return;
    const d = work.datasets[+i];
    if (!confirm(`「${d.title || d.fileName}」を一覧から外しますか？\n（元のファイルは消えません。そろえ方は残ります）`)) return;
    edit(`「${d.title || d.fileName}」を外す`, () => { work.datasets.splice(+i, 1); });
  });
  $("dsList").addEventListener("dragstart", (e) => {
    const el = e.target.closest?.(".ds");
    if (!el) return;
    dragFrom = +el.dataset.i;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", work.datasets[dragFrom].title || "");
    el.classList.add("dragging");
  });
  $("dsList").addEventListener("dragover", (e) => {
    if (dragFrom == null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const to = dropIndex(e), cards = [...document.querySelectorAll("#dsList .ds")];
    cards.forEach((el) => el.classList.remove("drop-before", "drop-after"));
    if (to === dragFrom || to === dragFrom + 1) return; // 今の位置のまま
    if (to < cards.length) cards[to].classList.add("drop-before"); else cards.at(-1)?.classList.add("drop-after");
  });
  $("dsList").addEventListener("drop", (e) => {
    if (dragFrom == null) return;
    e.preventDefault();
    e.stopPropagation();
    const from = dragFrom, to = dropIndex(e), d = work.datasets[from];
    dragFrom = null;
    clearDropMarks();
    edit(`「${d.title || d.fileName}」を並べ替える`, () => moveItem(work.datasets, from, to));
  });
  $("dsList").addEventListener("dragend", () => { dragFrom = null; clearDropMarks(); });
}
// ドラッグで並べ替え（カードの上半分なら前、下半分なら後ろに入れる。並べた順に縦に積む）
export let dragFrom = null;
export const clearDropMarks = () => document.querySelectorAll("#dsList .ds").forEach((el) => el.classList.remove("drop-before", "drop-after", "dragging"));
export function dropIndex(e) {
  const el = e.target.closest?.("#dsList .ds");
  if (!el) return work.datasets.length;
  const r = el.getBoundingClientRect(), i = +el.dataset.i;
  return e.clientY < r.top + r.height / 2 ? i : i + 1;
}
