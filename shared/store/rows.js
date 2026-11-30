/*
 * データのリスト（索引）の行と、検索・版の一覧（VISION.md「サーバーからの取得」）。画面にも置き場所にも依存しない。
 * 同期フォルダ（index/list.json）・Web API（SharePoint のリスト）・フローの処理（flow.js）・自動テストで同じものを使う。
 *
 * データのリストの行（データ1件につき1行で、最新の版を表す）
 *   { id, title, project: { id, name } | null, period: { from, to }（データの時期の年）| null（時期不明）, tags: [タグ], attrs: [行属性の名前],
 *     items: [項目の印], conds: [条件の値の印], meta: データの情報（画面に出すだけ。絞り込みには使わない）,
 *     firstUploadedAt: 初版のアップロード日時, uploadedAt: 最新のアップロード日時, uploadedBy }
 *   版はアップロード日時で指す（データの id＋uploadedAt。ファイルの場所では指さない）。画面の番号（v1, v2, …）は日時の順に数える
 *   SharePoint の列：時期の始め・終わり（数値）と初版・最新のアップロード日時（日付）は1つの値の列なので、インデックスを付けて絞り込める
 *   items・conds・attrs・tags は SharePoint では複数選択の選択肢の列（値の追加あり）。印の作り方は itemMark・condMarks：
 *     項目：外部の DB と連携していれば ID、ほかは名前 ／ 条件の値：連携していれば ID、ほかは「条件の名前:値」
 *
 * 検索の条件（query）：{ text: 名前の一部, project: プロジェクトの ID, tags, items, conds, attrs: [印]（すべて含む）, from, to: "YYYY-MM-DD"（アップロード日）,
 *                       periodFrom, periodTo: 年（データの時期がこの範囲に重なるもの。時期不明のデータは出さない） }
 * 検索の結果：{ total: 合った件数, list: [リストの行]（新しい順に limit 件まで） }
 */
import { readMeta, readPeriod } from "../long.js";

const str = (v) => (v == null ? "" : String(v).trim());
const strs = (a) => [...new Set((Array.isArray(a) ? a : a && typeof a === "object" && Array.isArray(a.results) ? a.results : []).map(str).filter(Boolean))];
// 比べるときの表記（全角・半角と大文字・小文字の違いを無視する）
const fold = (v) => str(v).normalize("NFKC").toLowerCase();

export const itemMark = (it) => str(it.key) || str(it.name);
export const condMarks = (c) => (c.values || []).map((v, i) => str(c.keys?.[i]) || `${str(c.name)}:${str(v)}`);
// 検索に使う列（データの中身から決まる。アップロードの日時と人のように、受け取る側が決める値は入らない）
export const SEARCH_FIELDS = ["title", "project", "period", "tags", "attrs", "items", "conds"];

/* アップロード形式のデータの情報（meta）から、リストの行を作る。日時と人は受け取る側が決めて渡す */
export function listRow(meta, { id, uploadedAt = "", uploadedBy = "", firstUploadedAt = uploadedAt } = {}) {
  const m = readMeta(meta) || { name: "", tags: [], period: null };
  return { id, title: m.name, project: m.project, period: m.period, tags: m.tags, attrs: strs(m.attrs),
           items: strs((m.items || []).map(itemMark)), conds: strs((m.conds || []).flatMap(condMarks)),
           meta: m, firstUploadedAt, uploadedAt, uploadedBy };
}
// 検索に使う列だけを取り出す（アプリがアップロードに添える形。受け取る側は、計算し直したものと比べる）
export const searchFields = (row) => Object.fromEntries(SEARCH_FIELDS.map((k) => [k, row[k] ?? null]));

// 受け取ったリストの行を確かめる（読む側。足りない値は空にする）
export function readListRow(r) {
  const p = r?.project && typeof r.project === "object" ? { id: str(r.project.id), name: str(r.project.name) } : null;
  return { id: str(r?.id), title: str(r?.title), project: p && (p.id || p.name) ? p : null, period: readPeriod(r?.period), tags: strs(r?.tags), attrs: strs(r?.attrs),
           items: strs(r?.items), conds: strs(r?.conds), meta: readMeta(typeof r?.meta === "string" ? JSON.parse(r.meta) : r?.meta),
           firstUploadedAt: str(r?.firstUploadedAt) || str(r?.uploadedAt), uploadedAt: str(r?.uploadedAt), uploadedBy: str(r?.uploadedBy) };
}

export const emptyQuery = () => ({ text: "", project: "", tags: [], items: [], conds: [], attrs: [], from: "", to: "", periodFrom: "", periodTo: "" });
const year = (v) => { const n = Number(str(v).normalize("NFKC")); return Number.isInteger(n) && n > 0 ? n : null; };
// アップロード日（利用者の PC の日付で比べる）
export const localDate = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// 条件が空か（空でも検索できる。そのときは新しい順）
export const isEmptyQuery = (q) => !str(q.text) && !str(q.project) && !str(q.from) && !str(q.to) && !year(q.periodFrom) && !year(q.periodTo) && ["tags", "items", "conds", "attrs"].every((k) => !q[k]?.length);

/* リストの行が条件に合うか（SharePoint では $filter に置き換える） */
export function matches(row, q) {
  const has = (list, marks) => { const s = new Set(list.map(fold)); return (marks || []).every((m) => s.has(fold(m))); };
  const day = localDate(row.uploadedAt), pf = year(q.periodFrom), pt = year(q.periodTo);
  // データの時期：範囲に重なるもの。時期不明のデータは、時期で探したときには出さない
  const inPeriod = !pf && !pt || !!row.period && (!pf || row.period.to >= pf) && (!pt || row.period.from <= pt);
  return inPeriod && (!str(q.text) || fold(row.title).includes(fold(q.text)))
    && (!str(q.project) || row.project?.id === str(q.project))
    && has(row.tags, q.tags) && has(row.items, q.items) && has(row.conds, q.conds) && has(row.attrs, q.attrs)
    && (!str(q.from) || day >= str(q.from)) && (!str(q.to) || day <= str(q.to));
}
// 新しい順に並べ、limit 件までにする
export function searchRows(rows, q, limit) {
  const hit = rows.filter((r) => matches(r, { ...emptyQuery(), ...q })).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  return { total: hit.length, list: hit.slice(0, limit) };
}
// データの版の一覧（古い順。no は 1 から）。latest は今の最新か
export function versionsOf(libRows, id, latestAt = "") {
  const vs = libRows.filter((r) => r.id === id).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt));
  const last = latestAt || vs.at(-1)?.uploadedAt;
  return vs.map((v, i) => ({ ...v, no: i + 1, latest: v.uploadedAt === last }));
}
