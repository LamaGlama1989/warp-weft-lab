/*
 * 組織の設定（VISION.md「外部の DB との連携 → 本体と組織の設定を分ける」）。Warp Lab と Weft Lab で共通。ブラウザの画面に依存しない。
 * 職場に固有のもの（連携する DB の一覧など）は、保管庫の site/site.json に置き（API.md「3. テスト用：同期フォルダの保管庫」）、
 * 本体は保管庫の窓口（../shared/store/）から受け取って、この部品で確かめるだけにする。外部の DB も窓口から読む（loadDb）。
 * site.json がなければプレーンな状態（連携する DB なし）で動く。他部署向けには、保管庫の site/ を入れ替える。
 *
 * site.json の形
 *   { "name": "組織の名前（表示用）",
 *     "dbs": [{
 *       "id"    : "LCCDB"                     DB の名前（画面・設定の鍵）
 *       "label" : "成分"                      画面に出す名前。横に付ける列の名前の頭にも使う（成分_名前）
 *       "source": "json"                      DB のファイルの形（SOURCES。省略すると json）。中身は保管庫の db/<id>.json（窓口の db）
 *       "name"  : "名前"                      DB の中で名前が入っている列（省略すると「名前」）
 *       "synonyms": "同義語"                  DB の中で同義語が入っている列（省略すると「同義語」。列がなければ同義語なし）。
 *                                             値は配列 ["K", "カリ"]。文字列なら JSON の配列か、改行・「|」・「,」・「、」で区切ったものとして読む
 *       "key"   : { "column": "LCCID" }       鍵の作り方。column：データに ID の列を持つ（列の名前は予約する）
 *               | { "name": "LFTTID", "prefix": "LFTTID", "sep": "_",
 *                   "parts": [{ "label": "試験年", "digits": 4 }, …] }   行属性から作る（parts の値を 0 で埋めてつなぐ）
 *       "link"  : "item" | "cond" | "project" 作るアプリで連携する先（key.column のときだけ）。cond は1つの表で1つまで。
 *                                             project はデータのプロジェクト（アップロードのときに必須）。組織の設定に1つまで
 *     }],
 *     "tags": ["予備試験", "本試験", …],     データに付けるタグの候補（候補にないタグも付けられる）
 *     "templates": [{
 *       "name": "成分分析",                     メニューに出す名前
 *       "note": "…",                            説明（メニューのツールチップ）。メニューの見出しはアプリが「テンプレートから」と出す
 *       "file": "templates/seibun.warp"         作るアプリの作業ファイル（「作業ファイルに保存」の .warp。保管庫の site/ からの道筋）。
 *     }] }                                      使うのは構造だけで、値は空にする。窓口の template({ id }) で読む（id はこの file）
 *   DB の読む先（url）とデータを集めるサーバー（server）の欄は持たない（あっても読まない）。読む先は保管庫が決める
 *
 * DB を読んだ形（読む形の違いは SOURCES で吸収する）：{ columns: [列の名前], records: [{ key, name, synonyms: [同義語], row: { 列の名前 → 値 } }] }
 *   同義語の列は名前を引くためだけに使い、columns には入れない（横に付ける列にしない）
 */
import { RESERVED } from "./long.js";

export const plainSite = () => ({ name: "", dbs: [], templates: [], tags: [] });

/* 読む形の種類 → 受け取った JSON を「行の配列（列の名前 → 値）」にする関数。種類を足すときは、ここに1行足す */
export const SOURCES = {
  // アプリが決めた単純な形：行の配列 [{ 列の名前: 値, … }]（{ rows: [...] } でもよい）
  json: (obj) => (Array.isArray(obj) ? obj : obj?.rows),
  // SharePoint のリスト（Microsoft Graph の /lists/{id}/items?expand=fields、または REST の /items）：{ value: [{ fields: {…} } | {…}] }
  sharepoint: (obj) => (obj?.value || obj?.d?.results || []).map((x) => x?.fields ?? x),
};

const str = (v) => (v == null ? "" : String(v).trim());

/* site.json の中身を確かめて、使う形にする。null ならプレーンな状態。おかしなところは理由を投げる */
export function readSite(obj) {
  if (obj == null) return plainSite();
  if (!obj || typeof obj !== "object") throw new Error("組織の設定（site.json）の形が正しくありません");
  const ids = new Set(), keyCols = new Set();
  const dbs = (obj.dbs || []).map((d, i) => {
    const id = str(d?.id), where = `組織の設定の ${i + 1} 番目の DB${id ? `（${id}）` : ""}`;
    if (!id) throw new Error(`${where}：id がありません`);
    if (ids.has(id)) throw new Error(`${where}：同じ id の DB が2つあります`);
    ids.add(id);
    const source = str(d.source) || "json";
    if (!SOURCES[source]) throw new Error(`${where}：読む形「${source}」が分かりません（${Object.keys(SOURCES).join("・")}）`);
    const k = d.key || {};
    let key;
    if (str(k.column)) {
      const column = str(k.column);
      if (RESERVED.includes(column) || keyCols.has(column)) throw new Error(`${where}：ID の列の名前「${column}」はほかと重なります`);
      keyCols.add(column);
      if (!["item", "cond", "project"].includes(d.link)) throw new Error(`${where}：連携する先（link）は item・cond・project のどれかにしてください`);
      key = { kind: "column", column };
    } else if (Array.isArray(k.parts) && k.parts.length) {
      const parts = k.parts.map((p) => ({ label: str(p?.label), digits: Math.max(0, Math.floor(Number(p?.digits) || 0)) }));
      if (parts.some((p) => !p.label)) throw new Error(`${where}：鍵の部品に名前（label）のないものがあります`);
      key = { kind: "compose", name: str(k.name) || id, prefix: str(k.prefix), sep: k.sep == null ? "_" : String(k.sep), parts };
    } else throw new Error(`${where}：鍵の作り方（key.column か key.parts）がありません`);
    return { id, label: str(d.label) || id, source, name: str(d.name) || "名前",
             synonyms: str(d.synonyms) || "同義語", key,
             link: key.kind === "column" ? d.link : null };
  });
  if (dbs.filter((d) => d.link === "project").length > 1) throw new Error("組織の設定に、プロジェクトの DB（link: project）が2つ以上あります");
  const templates = (Array.isArray(obj.templates) ? obj.templates : []).map((t, i) => {
    const name = str(t?.name), where = `組織の設定の ${i + 1} 番目のテンプレート${name ? `（${name}）` : ""}`;
    if (!name) throw new Error(`${where}：名前（name）がありません`);
    if (!str(t.file)) throw new Error(`${where}：作業ファイル（file）がありません`);
    return { name, note: str(t.note), id: str(t.file) };
  });
  const tags = [...new Set((Array.isArray(obj.tags) ? obj.tags : []).map(str).filter(Boolean))];
  return { name: str(obj.name), dbs, templates, tags };
}
// 予約する列名：本体の決まった列名 ＋ 組織の設定にある ID の列の名前
export const keyColumns = (site) => site.dbs.filter((d) => d.key.kind === "column").map((d) => d.key.column);
export const reservedNames = (site) => [...RESERVED, ...keyColumns(site)];
// 作るアプリで、項目（link: item）・条件（link: cond）と連携できる DB
export const linkDbs = (site, link) => site.dbs.filter((d) => d.link === link);
// プロジェクトの DB（link: project）。なければ null（プロジェクトを必須にしない）
export const projectDb = (site) => site.dbs.find((d) => d.link === "project") || null;
export const dbById = (site, id) => site.dbs.find((d) => d.id === id) || null;

/* 同義語の列の値を配列にする（配列・SharePoint の複数選択 { results: [...] }・JSON の配列の文字列・区切った文字列）。空や重なりは除く */
export function readSynonyms(v) {
  let a = v;
  if (a && typeof a === "object" && !Array.isArray(a)) a = a.results;
  if (typeof a === "string") {
    const t = a.trim();
    if (t.startsWith("[")) { try { a = JSON.parse(t); } catch { a = t.slice(1, -1).split(","); } }
    else a = t.split(/[\n|,、;；]/);
  }
  if (!Array.isArray(a)) return [];
  return [...new Set(a.map((x) => str(x).replace(/^["']|["']$/g, "").trim()).filter(Boolean))];
}

/* DB の中身を、読んだ形にする（fetch しない。テストからも呼ぶ） */
export function readDb(db, obj) {
  const rows = SOURCES[db.source](obj);
  if (!Array.isArray(rows)) throw new Error(`DB「${db.label}」の中身が読めません`);
  const keyCol = db.key.kind === "column" ? db.key.column : db.key.name;
  const columns = [];
  for (const r of rows) for (const c of Object.keys(r || {})) if (!columns.includes(c) && !c.startsWith("@odata") && c !== db.synonyms) columns.push(c);
  const records = rows.map((r) => ({ key: str(r?.[keyCol]), name: str(r?.[db.name]), synonyms: readSynonyms(r?.[db.synonyms]), row: r || {} }))
    .filter((r) => r.key);
  return { columns, records, byKey: new Map(records.map((r) => [r.key, r])), byName: new Map(records.map((r) => [r.name, r])) };
}
/* 組織の設定を保管庫から読む（なければプレーンな状態） */
export async function loadSite(store) { return readSite(await store.site()); }
// DB を保管庫から読む（同じ保管庫・同じ DB は1回だけ読む。fresh なら読み直す：管理者が ID を付けたあとなど）
const cache = new WeakMap();
export function loadDb(store, db, { fresh = false } = {}) {
  if (!cache.has(store)) cache.set(store, new Map());
  const c = cache.get(store);
  if (fresh || !c.has(db.id)) {
    c.set(db.id, store.db({ id: db.id }).then((obj) => readDb(db, obj))
      .catch((e) => { c.delete(db.id); throw new Error(`DB「${db.label}」を読めませんでした：${e.message}`); }));
  }
  return c.get(db.id);
}

/* 行属性から鍵を作る（key.kind が compose の DB）。values は parts の順の値。作れなければ null と理由 */
export function composeKey(db, values) {
  const k = db.key, out = [];
  for (let i = 0; i < k.parts.length; i++) {
    const p = k.parts[i], v = str(values[i]);
    if (!v) return { key: null, why: `${p.label}が空` };
    if (!/^\d+$/.test(v)) return { key: null, why: `${p.label}が数でない` };
    if (p.digits && v.replace(/^0+(?=\d)/, "").length > p.digits) return { key: null, why: `${p.label}が ${p.digits} 桁を超える` };
    out.push(p.digits ? v.replace(/^0+(?=\d)/, "").padStart(p.digits, "0") : v);
  }
  return { key: [k.prefix, ...out].filter((x) => x !== "").join(k.sep), why: "" };
}
