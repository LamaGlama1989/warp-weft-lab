/*
 * 保管庫の窓口の「同期フォルダ」の作り（開発の dev-store/ とユーザーテストの SharePoint のフォルダ。API.md「3. テスト用：同期フォルダの保管庫」）。
 * フォルダは File System Access API のフォルダの扱い（FileSystemDirectoryHandle）で受け取る。利用者が選んだフォルダでも、
 * ブラウザのアプリ専用の仮のフォルダ（Origin Private File System。自動テスト）でも同じに動く。フォルダの構成は flow.js の説明のとおり。
 *
 * 読むもの：site/（組織の設定・テンプレート）・db/（外部の DB の写し）・index/list.json（索引）・library/（確かめ済みのデータ）
 * 書くもの：inbox/ に新しい名前のファイルを足すだけ（upload）。索引とライブラリはフロー（開発ではフローのまね）だけが書く
 * processInbox は、受け口のファイルをフローと同じ手順で処理する（自動テストで、フォルダの上の流れを最後まで試すため）
 */
import { readUpload } from "../long.js";
import { StoreError, fail, checkStore, ACCEPTED } from "./contract.js";
import { searchRows } from "./rows.js";
import { readIndex, emptyIndex, libraryPath, inboxName, toInbox, receive, rejectNote, MARKER_FORMAT } from "./flow.js";

export const MARKER = "warpweftlab.json";
const ID = /^[\w.-]+$/;                              // DB の id・データの id に使える文字
const TEMPLATE = /^templates\/[^/\\]+\.warp$/;       // テンプレートの id（site/ からの道筋）

// フォルダの読み書きのエラーを、窓口のエラーにする（中の様子は出さない）
function storeError(e, what) {
  if (e instanceof StoreError) return e;
  if (e?.name === "NotFoundError" || e?.name === "TypeMismatchError") return new StoreError("not_found", `${what}が見つかりません`);
  if (["NotAllowedError", "SecurityError", "NoModificationAllowedError"].includes(e?.name)) return new StoreError("forbidden", `${what}を読み書きする許可がありません`);
  if (e instanceof SyntaxError) return new StoreError("server_error", `${what}が壊れています`);
  if (e?.name === "QuotaExceededError") return new StoreError("unavailable", "保存する場所がいっぱいです");
  return new StoreError("unavailable", `${what}を読み書きできませんでした`);
}
async function dirAt(root, parts, create = false) {
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}
async function fileAt(root, path, create = false) {
  const parts = path.split("/");
  const d = await dirAt(root, parts.slice(0, -1), create);
  return d.getFileHandle(parts.at(-1), { create });
}
export async function readText(root, path) { return (await (await fileAt(root, path)).getFile()).text(); }
export async function writeText(root, path, text) {
  const w = await (await fileAt(root, path, true)).createWritable();
  await w.write(text);
  await w.close();
}
// ファイルの一覧をまとめて書く（seed.js の結果を置くときなど）
export async function writeFiles(root, files) { for (const f of files) await writeText(root, f.path, f.text); }
async function readJson(root, path, what) {
  try { return JSON.parse(await readText(root, path)); } catch (e) { throw storeError(e, what); }
}
async function loadIndex(root) {
  const obj = await readJson(root, "index/list.json", "索引（データのリスト）");
  try { return readIndex(obj); } catch { throw new StoreError("server_error", "索引（データのリスト）が壊れています"); }
}

/* フォルダを保管庫として開く。目印（warpweftlab.json）がなければ、違うフォルダとして断る */
export async function openFolderStore(root, { limit = 50 } = {}) {
  let marker;
  try { marker = JSON.parse(await readText(root, MARKER)); } catch { marker = null; }
  if (marker?.format !== MARKER_FORMAT) fail("not_found", "保管庫のフォルダではありません（目印のファイル warpweftlab.json がありません）");
  return checkStore({
    kind: "folder",
    name: root.name,   // 画面に出すフォルダの名前
    root,              // フォルダの扱い（自動テストが processInbox で受け口を処理するときだけ使う）
    limit,
    async site() {
      try { return JSON.parse(await readText(root, "site/site.json")); }
      catch (e) { if (e?.name === "NotFoundError") return null; throw storeError(e, "組織の設定"); } // なければプレーンな状態
    },
    async template({ id } = {}) {
      if (!TEMPLATE.test(String(id ?? ""))) fail("bad_request", "テンプレートの指定が正しくありません");
      return readJson(root, "site/" + id, "テンプレート");
    },
    async db({ id } = {}) {
      if (!ID.test(String(id ?? ""))) fail("bad_request", "DB の指定が正しくありません");
      return readJson(root, `db/${id}.json`, `DB「${id}」`);
    },
    async search(query = {}) {
      return searchRows((await loadIndex(root)).rows, query, limit);
    },
    async versions({ id } = {}) {
      return (await loadIndex(root)).versions.filter((v) => v.id === id)
        .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt)).map(({ uploadedAt, uploadedBy }) => ({ uploadedAt, uploadedBy }));
    },
    async get({ id, uploadedAt } = {}) {
      if (!ID.test(String(id ?? ""))) fail("bad_request", "データの指定が正しくありません");
      const idx = await loadIndex(root);
      const at = uploadedAt || idx.rows.find((r) => r.id === id)?.uploadedAt;
      if (!at || !idx.versions.some((v) => v.id === id && v.uploadedAt === at)) fail("not_found", "データが見つかりません");
      return readJson(root, libraryPath(id, at), "データ");
    },
    async upload({ data, row } = {}) {
      let up;
      try { up = readUpload(data); } catch (e) { fail("bad_request", e.message); }
      const text = JSON.stringify(toInbox(data, row || {}));
      try { await writeText(root, "inbox/" + inboxName(up.id), text); } catch (e) { throw storeError(e, "アップロードの受け口（inbox）"); }
      return { id: up.id, state: ACCEPTED };
    },
  });
}

/* 受け口のファイルを、フローと同じ手順で処理する（自動テスト用）。作成日時はファイルの更新日時、作成者は createdBy。
 * 受け付けたら library/ に置いて索引を直し、断ったら rejected/ に移して理由を書く。受け口のファイルは消す。返すのは処理の結果の一覧 */
export async function processInbox(root, { createdBy = "" } = {}) {
  const inbox = await dirAt(root, ["inbox"], true), out = [];
  let index;
  try { index = readIndex(JSON.parse(await readText(root, "index/list.json"))); } catch { index = emptyIndex(); }
  const names = [];
  for await (const [name, h] of inbox.entries()) if (h.kind === "file" && name.endsWith(".json")) names.push(name);
  for (const name of names.sort()) {
    const f = await (await inbox.getFileHandle(name)).getFile();
    const res = receive({ text: await f.text(), createdAt: new Date(f.lastModified).toISOString(), createdBy }, index);
    if (res.ok) {
      await writeText(root, res.path, res.body);
      index = res.index;
      await writeText(root, "index/list.json", JSON.stringify(index));
    } else {
      await writeText(root, "rejected/" + name, await f.text());
      await writeText(root, `rejected/${name}.reason.json`, JSON.stringify(rejectNote(name, res)));
    }
    await inbox.removeEntry(name);
    out.push({ name, ...res, body: undefined, index: undefined });
  }
  return out;
}
