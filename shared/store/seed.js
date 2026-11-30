/*
 * 保管庫のフォルダの最初の中身を、リポジトリのデモのデータから作る（開発の dev-store/ と、自動テストの仮のフォルダ）。
 * 読み書きはしない：read(リポジトリの根からの道筋) → 中身の文字（なければ null）を受け取り、置くファイルの一覧 [{ path, text }] を返す。
 * 書くのは呼ぶ側（ブラウザは folder.js の writeFiles、Node.js は tools/ のスクリプト）。
 *
 *   site/site.json           ← site/site.json（DB の url と server の欄を外す。DB はいつも db/<DB の id>.json から読む）
 *   site/templates/…         ← site.json の templates の file
 *   db/<DB の id>.json        ← site.json の DB の url（site/ からの相対）
 *   library/<id>/<日時の印>.json と index/list.json ← shared/demo-server/（library.json の版ごとのファイル）。索引は flow.js と同じ作り方
 *   warpweftlab.json         ← 目印
 *   inbox/・rejected/         ← 空のフォルダ（目印のファイル .keep を置く）
 */
import { listRow } from "./rows.js";
import { emptyIndex, libraryPath, MARKER_FORMAT, MARKER_VERSION } from "./flow.js";

const DEMO_SERVER = "shared/demo-server/";
// site/ からの相対の道筋を、リポジトリの根からの道筋にする（"../shared/demo-db/x.json" → "shared/demo-db/x.json"）
const fromSite = (p) => decodeURIComponent(new URL(p, "http://x/site/").pathname.slice(1));

export async function seedFiles(read) {
  const files = [];
  const put = (path, text) => files.push({ path, text });
  const json = async (p) => { const t = await read(p); return t == null ? null : JSON.parse(t); };
  put("warpweftlab.json", JSON.stringify({ format: MARKER_FORMAT, version: MARKER_VERSION, note: "Warp Lab・Weft Lab の保管庫（開発用。デモのデータから作った）" }, null, 1));
  put("inbox/.keep", "");
  put("rejected/.keep", "");

  // 組織の設定・テンプレート・外部の DB
  const site = await json("site/site.json");
  if (site) {
    for (const d of site.dbs || []) {
      const t = await read(fromSite(d.url));
      if (t == null) throw new Error(`デモの DB「${d.id}」のファイル（${d.url}）がありません`);
      put(`db/${d.id}.json`, t);
    }
    for (const t of site.templates || []) {
      const text = await read(fromSite(t.file));
      if (text == null) throw new Error(`デモのテンプレート「${t.name}」のファイル（${t.file}）がありません`);
      put(`site/${t.file}`, text);
    }
    const out = { ...site, dbs: (site.dbs || []).map(({ url, ...d }) => d) };
    delete out.server;
    put("site/site.json", JSON.stringify(out, null, 1));
  }

  // データのライブラリと索引
  const lib = await json(DEMO_SERVER + "library.json");
  const index = emptyIndex();
  if (lib) {
    const vers = (lib.rows || []).slice().sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
    const latest = new Map();
    for (const v of vers) {
      const text = await read(DEMO_SERVER + v.file);
      if (text == null) throw new Error(`デモのファイル（${v.file}）がありません`);
      const at = new Date(v.uploadedAt).toISOString();
      put(libraryPath(v.id, at), text);
      index.versions.push({ id: v.id, uploadedAt: at, uploadedBy: v.uploadedBy || "" });
      latest.set(v.id, { meta: JSON.parse(text).meta, at, by: v.uploadedBy || "", first: latest.get(v.id)?.first ?? at });
    }
    for (const [id, x] of latest) index.rows.push(listRow(x.meta, { id, uploadedAt: x.at, uploadedBy: x.by, firstUploadedAt: x.first }));
  }
  put("index/list.json", JSON.stringify(index));
  return files;
}
