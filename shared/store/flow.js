/*
 * アップロードを受け取る処理（API.md「開発用：フローのまね」）。フォルダや SharePoint の読み書きから切り離した、ただの関数。
 * 同じものを、開発のフローのまね（tools/flow-mimic.mjs。Node.js）・自動テスト・本番の Web API（Azure Functions。Node.js）で使う。
 * ユーザーテストの Power Automate のフローは、この関数とそのテスト（tests.js）を仕様書として、同じ動きに作る。
 *
 * 同期フォルダの構成（API.md「3. テスト用：同期フォルダの保管庫」）
 *   warpweftlab.json   目印（{ format: MARKER_FORMAT, version }）
 *   site/              組織の設定（site.json・templates/）
 *   db/<DB の id>.json 外部の DB の写し
 *   index/list.json    索引（INDEX_FORMAT。下）。フローだけが書く
 *   library/<データの id>/<アップロード日時の印>.json  確かめ済みのアップロード形式の JSON。フローだけが書く
 *   inbox/<データの id>_<乱数>.json                     アップロードの受け口（INBOX_FORMAT。下）。アプリが書く
 *   rejected/          確かめて断ったファイルと、その理由（<元の名前>.reason.json）。フローだけが書く
 *
 * 受け口のファイル（inbox）：{ format: INBOX_FORMAT, version, data: アップロード形式の JSON, row: 検索用の列（rows.js の searchFields） }
 *   row はアプリが計算して添える（Power Automate の式で計算し直すのは重いため、フローは写すだけ）。この関数は計算し直して比べ、合わなければ断る
 * 索引（index/list.json）：{ format: INDEX_FORMAT, version, rows: [データのリストの行（rows.js）], versions: [{ id, uploadedAt, uploadedBy }] }
 *   rows はデータ1件につき1行（最新の版）。versions はすべての版（古い版も消さない）
 * アップロードの日時と人は、受け取る側が決める（同期フォルダではファイルの作成日時と作成者）。アプリが送った値は使わない
 */
import { readUpload } from "../long.js";
import { listRow, readListRow, searchFields } from "./rows.js";

export const MARKER_FORMAT = "warpweftlab-store", MARKER_VERSION = 1;
export const INBOX_FORMAT = "warpweftlab-inbox", INBOX_VERSION = 1;
export const INDEX_FORMAT = "warpweftlab-index", INDEX_VERSION = 1;
export const MAX_BYTES = 20 * 1024 * 1024;   // 受け取るファイルの大きさの上限
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const emptyIndex = () => ({ format: INDEX_FORMAT, version: INDEX_VERSION, rows: [], versions: [] });
// 索引を読む（形が違えば理由を投げる）
export function readIndex(obj) {
  if (obj?.format !== INDEX_FORMAT || obj.version !== INDEX_VERSION) throw new Error("索引（index/list.json）の形が違います");
  const s = (v) => (v == null ? "" : String(v).trim());
  return { format: INDEX_FORMAT, version: INDEX_VERSION,
           rows: (Array.isArray(obj.rows) ? obj.rows : []).map(readListRow).filter((r) => r.id),
           versions: (Array.isArray(obj.versions) ? obj.versions : []).map((v) => ({ id: s(v?.id), uploadedAt: s(v?.uploadedAt), uploadedBy: s(v?.uploadedBy) }))
             .filter((v) => v.id && v.uploadedAt) };
}

// アップロード日時 → ファイルの名前に使える印（2026-11-30T12:34:56.789Z → 20261130T123456789Z）
export const stampOf = (iso) => String(iso).replace(/[-:.]/g, "");
export const libraryPath = (id, uploadedAt) => `library/${id}/${stampOf(uploadedAt)}.json`;
// 受け口のファイルの名前（毎回新しい名前にして、みんなで書き換えるファイルを作らない）
export const inboxName = (id, rand = Math.random().toString(16).slice(2, 10).padEnd(8, "0")) => `${id}_${rand}.json`;
// 受け口のファイルの中身（アプリが書く）
export const toInbox = (data, row) => ({ format: INBOX_FORMAT, version: INBOX_VERSION, data, row: searchFields(row) });

const canon = (v) => JSON.stringify(v, (k, x) => x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x);
const reject = (code, reason) => ({ ok: false, code, reason });

/*
 * 受け口に届いたファイル1つを処理する。
 *   file：{ text: 中身の文字, createdAt: 作成日時（ISO）, createdBy: 作成者 }
 *   index：今の索引（readIndex の形）
 * 返すもの
 *   受け付けた：{ ok: true, id, uploadedAt, uploadedBy, path: 置く場所（libraryPath）, body: 置く中身（アップロード形式の JSON の文字）, index: 新しい索引 }
 *   断った    ：{ ok: false, code: 窓口のエラーの code, reason: 人に見せる理由 }（呼ぶ側は rejected/ へ移し、理由を書く）
 */
export function receive(file, index) {
  const text = String(file?.text ?? "");
  if (new Blob([text]).size > MAX_BYTES) return reject("too_large", `ファイルが大きすぎます（上限 ${MAX_BYTES / 1024 / 1024} MB）`);
  let obj;
  try { obj = JSON.parse(text); } catch { return reject("bad_request", "JSON ではありません"); }
  if (obj?.format !== INBOX_FORMAT || obj.version !== INBOX_VERSION) return reject("bad_request", "アップロードの受け口の形ではありません");
  let up;
  try { up = readUpload(obj.data); } catch (e) { return reject("bad_request", e.message); }
  if (!UUID.test(up.id)) return reject("bad_request", "データセットの id が正しくありません");
  const uploadedAt = new Date(file?.createdAt ?? "");
  if (isNaN(uploadedAt)) return reject("server_error", "ファイルの作成日時が読めません");
  const at = uploadedAt.toISOString(), by = String(file?.createdBy ?? "").trim();
  // 検索用の列：アプリが添えたものと、中身から計算し直したものが合うか
  const row = listRow(obj.data.meta, { id: up.id });
  if (canon(searchFields(row)) !== canon(searchFields({ ...obj.row }))) return reject("bad_request", "検索用の列が、データの中身と合いません");
  if (index.versions.some((v) => v.id === up.id && v.uploadedAt === at)) return reject("bad_request", "同じ日時の版がすでにあります");

  // 版を足し、そのデータの行を作り直す（最新の版の中身・初版の日時）。遅れて届いた古い版なら、行の中身は今の最新のまま
  const mine = [...index.versions.filter((v) => v.id === up.id), { id: up.id, uploadedAt: at, uploadedBy: by }]
    .sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
  const versions = [...index.versions.filter((v) => v.id !== up.id), ...mine], latest = mine.at(-1), first = mine[0];
  const old = index.rows.find((r) => r.id === up.id);
  const base = latest.uploadedAt === at || !old ? row : old;
  const next = { ...base, firstUploadedAt: first.uploadedAt, uploadedAt: latest.uploadedAt, uploadedBy: latest.uploadedBy };
  const rows = old ? index.rows.map((r) => (r.id === up.id ? next : r)) : [...index.rows, next];
  return { ok: true, id: up.id, uploadedAt: at, uploadedBy: by, path: libraryPath(up.id, at), body: JSON.stringify(obj.data),
           index: { format: INDEX_FORMAT, version: INDEX_VERSION, rows, versions } };
}
// 断ったときに rejected/ に書く理由
export const rejectNote = (name, res, at = new Date().toISOString()) => ({ file: name, code: res.code, reason: res.reason, at });
