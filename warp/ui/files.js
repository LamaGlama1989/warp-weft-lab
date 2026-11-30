/*
 * Warp Lab の画面：作業ファイルの保存・読み込み、アップロード、サーバーから開く（形式は warp/model/formats.js）、保管庫のフォルダを選び直す。
 * サーバー（保管庫）とのやり取りは、すべて保管庫の窓口（../../shared/store/）を通す。
 */
import { UPLOAD_FORMAT } from "../../shared/long.js";
import { listRow } from "../../shared/store/rows.js";
import { STORED } from "../../shared/store/contract.js";
import { pickStore } from "../../shared/ui/storepick.js";
import { openFinder } from "../../shared/finder.js";
import { $, LONG_TOAST_MS, TOAST_MS, toast } from "../../shared/ui/dom.js";
import { normalizeAttrs, trimAll } from "../model/table.js";
import { ID_RE, LOCAL_FORMAT, WORK_EXT, newTable, readProject, toProjectJson, toUpload, wrongFormat } from "../model/formats.js";
import { ensureDatasetId, hooks, model, setRedoStack, setState, snapshot, state, undoStack, updateUndoButtons, store } from "./core.js";
import { fileBase, longData } from "./longview.js";
import { dbs, missingIds, openMissing, projDb, refreshDbs, site } from "./dblink.js";
import { reset } from "./render.js";
import { metaNeeds, openMeta } from "./meta.js";

/* ---------- 保存形式（項目・条件の定義 + 縦持ちレコード） ---------- */
// 作業ファイル（.warp。LOCAL_FORMAT）かアップロード形式（UPLOAD_FORMAT）を読み込む（読み方は warp/model/formats.js の readProject）
export function loadProject(obj) {
  const id = typeof obj.id === "string" && ID_RE.test(obj.id.trim()) ? obj.id.trim() : ""; // 形の違う id は引き継がない
  setState(newTable(readProject(obj), id));
  normalizeAttrs(state);
  loadFixed = trimAll(state);
}
export const projectJson = () => toProjectJson(state);
export let loadFixed = { n: 0, msg: "" }; // 直前の読み込みで整えた数と内容
export const loadedMsg = () => "読み込みました" + (loadFixed.n ? `（${loadFixed.msg}：${loadFixed.n} 件）` : "");
export function setupFiles() {
  $("btnSave").addEventListener("click", () => hooks.download(`${fileBase()}${WORK_EXT}`, JSON.stringify(projectJson(), null, 2), "application/json"));
  $("btnUpload").addEventListener("click", () => upload());
  onJsonFile("fileLoad", (obj) => openFile(obj, LOCAL_FORMAT));
  $("btnServer").addEventListener("click", openServer);
  $("btnStore").addEventListener("click", chooseStore);
}
// アップロード形式（作り方は warp/model/formats.js の toUpload）
export function uploadJson() {
  return toUpload(state, model, longData(), { id: ensureDatasetId(), dbIds: new Set(site.dbs.map((d) => d.id)), projectDb: !!projDb() });
}
/* アップロードの順：エラー → データの情報の最終確認 → 外部の DB の ID（プロジェクトの ID も）→ 書き出す。
 * データの情報は、入力済みでも毎回ダイアログで確かめてもらう（作り始めに仮の名前・プロジェクトを入れていることがあるため）。
 * ダイアログで「決定してアップロード」を押すと、confirmed で続きから呼ぶ */
export async function upload({ confirmed = false } = {}) {
  // 管理者が ID を付けたばかりかもしれないので、DB を読み直して付け直す（連携する DB がなければ待たない）
  if (missingIds().length) await refreshDbs();
  const errs = model.errors;
  if (errs.length) {
    alert(`アップロードできるのは、確認が必要な点（エラー）がすべて解決した表だけです。あと ${errs.length} 件あります。\n\n` +
          errs.slice(0, 8).map((m) => "・" + m.text).join("\n") + (errs.length > 8 ? "\n…" : ""));
    return;
  }
  if (!confirmed || metaNeeds().length) { openMeta({ then: () => upload({ confirmed: true }) }); return; }
  const miss = missingIds();
  if (miss.length) { openMissing(miss); return; }
  if (model.hidden && !confirm(`表に出ていない入力済みのデータ ${model.hidden} セルは、アップロード用のファイルに含めません。続けますか？`)) return;
  if (!store) { noStore(); return; }
  const data = uploadJson();
  try {
    const r = await store.upload({ data, row: listRow(data.meta, { id: data.id }) });
    toast(r.state === STORED ? "アップロードしました。サーバーから開けます"
      : "アップロードを受け付けました。確かめてから、数分でサーバーの検索に出ます", LONG_TOAST_MS);
  } catch (e) { alert("アップロードできませんでした：" + e.message); }
}
/* ファイルの入口は3つ。作業ファイル（LOCAL_FORMAT）とアップロード用（UPLOAD_FORMAT）は用途を分けるので、入口ごとに受け付ける形式を決める
 *   読み込む → 作業ファイルから：LOCAL_FORMAT
 *   読み込む → サーバーから    ：UPLOAD_FORMAT（保管庫の窓口の get で取ったもの）
 *   新しく作る → 作業ファイルから：LOCAL_FORMAT の構造だけ（値は空） */
export function onJsonFile(id, run) {
  $(id).addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try { run(JSON.parse(await f.text())); }
    catch (err) { alert("読み込みに失敗しました: " + err.message); }
  });
}
export function openFile(obj, format, note = "") {
  const wrong = wrongFormat(format, obj?.format);
  if (wrong) throw new Error(wrong);
  if (obj?.format !== format) throw new Error("このアプリで保存したファイルではありません");
  const prev = snapshot();
  loadProject(obj);
  undoStack.push(prev); setRedoStack([]); updateUndoButtons();
  reset();
  toast((note ? note + "。" : "") + loadedMsg(), loadFixed.n || note ? LONG_TOAST_MS : TOAST_MS);
}
/* サーバーから開く（VISION.md「サーバーからの取得」）。検索して選ぶダイアログは Weft Lab と共通の部品（../shared/finder.js）。
 * 保管庫につながっていなければ、選び直せるように知らせる */
export function openServer() {
  if (!store) { noStore(); return null; }
  return openFinder({
    site, store, getDb: (id) => dbs.get(id)?.data || null, multiple: false,
    onOpen: ([p]) => openFile(p.obj, UPLOAD_FORMAT, p.version.latest ? ""
      : `古い版（v${p.version.no}。最新は v${p.row.versions?.length || "?"}）を開きました。アップロードすると、この版をもとにした新しい版になります`),
  });
}

/* 保管庫のフォルダ：つながっていないことを知らせる・選び直す（選び直したら、組織の設定から読み直すために開き直す） */
export const noStore = () => toast("保管庫のフォルダにつながっていません。「読み込む → 保管庫のフォルダ」で選んでください", LONG_TOAST_MS,
  { label: "フォルダを選ぶ", run: chooseStore });
export async function chooseStore() {
  if (await pickStore()) location.reload();
}
export function renderStoreName() {
  $("storeName").textContent = store ? store.name : "つながっていない";
}
