/*
 * 保管庫の窓口を開く（API.md「段階ごとの構成」「接続先の切り替え」）。どの作りを使うかは、リポジトリの根の app-config.json で決める。
 *   { "store": "folder" }   同期フォルダ（開発の dev-store/・ユーザーテストの SharePoint のフォルダ）。なければこれ
 *   { "store": "webapi" }   本番の Web API（Azure。まだ作っていない）
 * 同期フォルダ：選んだフォルダはブラウザ（IndexedDB）に覚え、次からは許可が続いていればそのまま開く。
 *   許可が切れた・まだ選んでいないときは、選ぶ画面（../ui/storepick.js）を出す（ブラウザの決まりで、許可を求めるには利用者の操作が要る）。
 * 自動テスト：ブラウザのアプリ専用の仮のフォルダに、デモのデータを入れて開く（openTestStore）。
 */
import { openFolderStore, writeFiles } from "./folder.js";
import { seedFiles } from "./seed.js";

const ROOT = new URL("../../", import.meta.url);
export async function readConfig() {
  try {
    const r = await fetch(new URL("app-config.json", ROOT), { cache: "no-cache" });
    if (r.ok) { const c = await r.json(); if (c?.store) return { store: String(c.store) }; }
  } catch {}
  return { store: "folder" };
}
export const folderSupported = () => typeof window.showDirectoryPicker === "function";

/* ---- 選んだフォルダを覚える（IndexedDB。フォルダの扱いは JSON にできないので localStorage には置けない） ---- */
const IDB = "warpweftlab", OS = "handles", KEY = "storeDir";
function idb() {
  return new Promise((ok, ng) => {
    const r = indexedDB.open(IDB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(OS);
    r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((ok, ng) => {
      const t = db.transaction(OS, mode), req = fn(t.objectStore(OS));
      t.oncomplete = () => ok(req?.result); t.onerror = () => ng(t.error);
    });
  } finally { db.close(); }
}
export const savedFolder = () => idbDo("readonly", (s) => s.get(KEY)).catch(() => null);
export const saveFolder = (h) => idbDo("readwrite", (s) => s.put(h, KEY));

/* 覚えたフォルダを、許可を求めずに開く（許可が続いていれば）。開けなければ null */
export async function reopenStore() {
  const h = await savedFolder();
  if (!h) return null;
  try {
    if ((await h.queryPermission({ mode: "readwrite" })) !== "granted") return null;
    return await openFolderStore(h);
  } catch { return null; }
}
/* フォルダの扱いから保管庫を開き、覚える（選ぶ画面から呼ぶ。許可は呼ぶ側が利用者の操作の中で求める） */
export async function useFolder(h) {
  const store = await openFolderStore(h);
  await saveFolder(h);
  return store;
}

/* 自動テスト用：ブラウザの仮のフォルダに、デモのデータを入れて開く（テストのたびに作り直す） */
export async function openTestStore(name = "test-store") {
  const opfs = await navigator.storage.getDirectory();
  await opfs.removeEntry(name, { recursive: true }).catch(() => {});
  const root = await opfs.getDirectoryHandle(name, { create: true });
  const read = async (p) => { const r = await fetch(new URL(p, ROOT), { cache: "no-cache" }); return r.ok ? r.text() : null; };
  await writeFiles(root, await seedFiles(read));
  return openFolderStore(root);
}
