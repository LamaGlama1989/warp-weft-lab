/*
 * Warp Lab：ファイルの形式：作業ファイル（.warp）とアップロード形式の書き出しと読み込み。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { NA, UPLOAD_FORMAT, UPLOAD_VERSION, isEmpty, isNA, readMeta, readPeriod } from "../../shared/long.js";
import { TYPES, colType, hasData } from "./values.js";
import { HUES, ITEM, applies, colKey, newUuid, vals } from "./table.js";

/* アップロード形式
 * サーバーに上げる形（VISION.md の「保存の形式」）。縦持ちの表が主で、作るアプリで開き直すための構造を添える。
 * 使うアプリ・サーバー・R や Python は、columns と rows（縦持ちの表）だけを読めばよい。
 *   columns：[{ name, role }]。role は row（行番号）・attr（行属性）・cond（条件）・item（項目）・value（値）・unit（単位）・type（型）・key（外部の DB の ID）
 *            列の並びと中身は longData と同じ（縦持ちデータの説明を参照）。key の列は { db, of } も持つ（読み戻すときは使わない。ID は構造にある）
 *   rows   ：縦持ちの表の行。値の入っていないセル（未入力）も行にする（途中まで入力したデータを開き直して続けられるように）
 *            値の列：未入力は ""、NA（測れなかった）は null、それ以外は入力したままの文字（「12.0」の桁を残す）
 *            条件の列：その項目に掛からない条件は null
 *   structure：多重ヘッダの構造（行属性・項目・条件・見出しの段の順・測らない組み合わせ）
 * アップロードできるのは、エラーがすべて解決した表だけ。エラーがなければ名前は重ならないので、
 * 縦持ちの表＋構造から、名前で突き合わせて元の表に必ず戻せる（行番号・行属性・条件の値・項目の名前 → 列）。
 * 表から外して残しているデータ（作業途中の仕組み）は含めない。単位と型の列は構造から作るので、戻すときは読まない */
// Warp Lab（作る）と Weft Lab（使う）とサーバーの約束になる名前は UPLOAD_FORMAT（../shared/long.js）
// ローカルに保存する作業ファイル（作業途中の控え）の形式の名前と拡張子。
// 中身は JSON だが、Warp Lab で読まないと意味がなく、アプリの外で直さないでほしいので .json にしない（Weft ファイルの .weft と同じ考え）。
// 読むときは拡張子ではなく中身の format で見分ける（拡張子を .warp に変えれば、前の .json もそのまま読める）
export const LOCAL_FORMAT = "warp-lab-table";
export const WORK_EXT = ".warp";
export function toUpload(st, model, long, ctx) {
  const { columns, rows } = long, iv = columns.findIndex((c) => c.role === "value");
  return { format: UPLOAD_FORMAT, version: UPLOAD_VERSION, id: ctx.id, savedAt: new Date().toISOString(), title: st.title.trim(),
           meta: metaJson(st, model, columns, rows, ctx),
           columns: columns.map(({ src, ...c }) => c),
           rows: rows.map((r) => r.map((x, i) => i === iv && isNA(x) ? null : x)),
           structure: { attrs: st.attrs, items: st.items, conds: st.conds, order: st.order, excluded: st.excluded } };
}
/* データの情報（アップロード形式の meta。../shared/long.js の説明を参照）。名前・プロジェクト・タグは人が入れたもの、ほかは表から作る。
 * columns・rows は longData の縦持ちデータ（アップロードできる表なので、エラーはない） */
export function metaJson(st, model, columns, rows, ctx) {
  const iv = columns.findIndex((c) => c.role === "value"), vs = rows.map((r) => r[iv]);
  const dbOf = (db) => (db && ctx.dbIds.has(db) ? db : null);
  const items = [...new Set(model.measures.map((c) => c.item))].map((it) => ({ name: it.name.trim(), unit: it.unit.trim(), type: TYPES[colType(it)].name,
    ...(dbOf(it.db) ? { db: it.db, key: it.ref || "" } : {}) }));
  const conds = model.condCols.map((c) => ({ name: c.name.trim(), values: vals(c).map((v) => v.text.trim()),
    ...(dbOf(c.db) ? { db: c.db, keys: vals(c).map((v) => v.ref || "") } : {}) }));
  return { name: st.title.trim(), ...(ctx.projectDb ? { project: { id: st.project.ref || "", name: st.project.name.trim() } } : {}), tags: [...st.tags],
           ...(st.period ? { period: { ...st.period } } : {}),
           attrs: [...model.leftAttrs, ...model.rightAttrs].map((a) => a.label.trim()), items, conds,
           counts: { rows: st.rows.filter(hasData).length, records: rows.length, values: vs.filter((v) => !isEmpty(v) && !isNA(v)).length, na: vs.filter(isNA).length } };
}
// アップロード形式から表を作る。突き合わせられない名前があれば、理由を投げる
export function fromUpload(obj) {
  if (![1, 2].includes(obj.version)) throw new Error("このバージョンのアプリで書き出したアップロード形式ではありません");
  const s = obj.structure || {}, conds = (s.conds || []).map(cleanCond), meta = readMeta(obj.meta);
  const st = { title: String(obj.title ?? meta?.name ?? ""), project: meta?.project ? { name: meta.project.name, ref: meta.project.id } : null, tags: meta?.tags, period: meta?.period,
               attrs: (s.attrs || []).map(cleanAttr), items: (s.items || []).map(cleanItem), conds,
               order: cleanOrder(s.order, conds), excluded: (s.excluded || []).map(String).filter((k) => KEY_RE.test(k)), rows: [] };
  const cols = (obj.columns || []).map((c) => ({ name: String(c?.name ?? "").trim(), role: c?.role }));
  const at = (role) => cols.findIndex((c) => c.role === role);
  const iRow = at("row"), iItem = at("item"), iVal = at("value");
  if (iRow < 0 || iItem < 0 || iVal < 0) throw new Error("行番号・項目・値の列がありません");
  const find = (role, list, nameOf) => cols.flatMap((c, i) => {
    if (c.role !== role) return [];
    const x = list.find((y) => nameOf(y).trim() === c.name);
    if (!x) throw new Error(`列「${c.name}」が構造にありません`);
    return [[i, x]];
  });
  const attrCols = find("attr", st.attrs, (a) => a.label), condCols = find("cond", st.conds, (c) => c.name);
  // 項目ごとの、掛かる条件（値のある条件だけ。列のキーと同じ決め方）
  const condsOf = new Map(st.items.map((it) => [it, st.conds.filter((c) => applies(c, it) && vals(c).length).map((c) => c.id).sort().join(",")]));
  (obj.rows || []).forEach((r, n) => {
    const where = `${n + 1} 件目（行番号 ${r?.[iRow]}）`;
    const ri = Number(r?.[iRow]) - 1;
    if (!Number.isInteger(ri) || ri < 0) throw new Error(`${where}: 行番号が正しくありません`);
    while (st.rows.length <= ri) st.rows.push({});
    const row = st.rows[ri];
    for (const [i, a] of attrCols) if (!isEmpty(r[i])) row[a.id] = String(r[i]);
    const cv = new Map();
    for (const [i, c] of condCols) {
      if (r[i] == null) continue;
      const v = c.values.find((x) => x.text.trim() === String(r[i]).trim());
      if (!v) throw new Error(`${where}: 条件「${c.name.trim()}」に値「${r[i]}」がありません`);
      cv.set(c.id, v.id);
    }
    const name = String(r[iItem] ?? "").trim(), sig = [...cv.keys()].sort().join(",");
    const its = st.items.filter((it) => it.name.trim() === name && condsOf.get(it) === sig);
    if (its.length !== 1) throw new Error(`${where}: 項目「${name}」の列を決められません`);
    const key = colKey(its[0].id, st.conds.filter((c) => cv.has(c.id)).map((c) => [c.id, cv.get(c.id)]));
    const v = r[iVal];
    if (v === null) row[key] = NA;
    else if (!isEmpty(v)) row[key] = String(v);
  });
  if (!st.rows.length) st.rows.push({});
  return st;
}

/* ---------- 作業ファイル ---------- */
export function toProjectJson(st) {
  const records = [];
  st.rows.forEach((r, ri) => { for (const [col, value] of Object.entries(r)) if (value !== "") records.push({ row: ri + 1, col, value }); });
  return { format: LOCAL_FORMAT, version: 5, ...(st.id ? { id: st.id } : {}), savedAt: new Date().toISOString(),
           title: st.title, ...(st.project.name ? { project: st.project } : {}), ...(st.tags.length ? { tags: st.tags } : {}),
           ...(st.period ? { period: st.period } : {}), rowCount: st.rows.length,
           attrs: st.attrs, items: st.items, conds: st.conds, order: st.order, excluded: st.excluded, records };
}
export const cleanType = (x) => ({ ...(TYPES[x.type] ? { type: x.type } : {}),
                            ...(Array.isArray(x.options) ? { options: [...new Set(x.options.map(String))] } : {}) });
/* id（行属性・項目・条件・値）：アプリが作るのは英数字だけ。ほかの文字（引用符など）を含むものは、壊れたか書き換えられたファイルとして断る
 * （id は画面の属性にそのまま入れるので、ほかの人がアップロードしたデータから画面を書き換えられないように）。列のキーは id を「|」「:」「,」でつないだもの */
export const ID_RE = /^[\w-]{1,64}$/, KEY_RE = /^[\w|:,-]{1,1024}$/;
export function cleanId(v, what = "id") {
  const s = String(v ?? "");
  if (!ID_RE.test(s)) throw new Error(`ファイルの中の${what}が正しくありません（英数字・_・- 以外の文字があります）`);
  return s;
}
export const cleanAttr = (a) => ({ id: cleanId(a.id, "行属性の id"), label: String(a.label ?? ""), side: a.side === "right" ? "right" : "left", ...cleanType(a) });
export const cleanRef = (x) => (x.ref ? { ref: String(x.ref) } : {});
// データの情報：プロジェクトは { name, ref }（ref はプロジェクトの DB の ID）、タグは文字の配列（重なりと空を除く）
export const cleanProject = (p) => ({ name: String(p?.name ?? ""), ...cleanRef(p || {}) });
export const cleanTags = (a) => [...new Set((Array.isArray(a) ? a : []).map((t) => String(t ?? "").trim()).filter(Boolean))];
export const cleanItem = (it) => ({ type: "number", ...cleanType(it), id: cleanId(it.id, "項目の id"), name: String(it.name ?? ""), unit: String(it.unit ?? ""),
                             ...(it.db ? { db: String(it.db) } : {}), ...cleanRef(it) });
export const cleanCond = (c, i) => ({ id: cleanId(c.id, "条件の id"), name: String(c.name ?? ""), show: c.show !== false, ...(c.db ? { db: String(c.db) } : {}),
                               values: (c.values || []).map((v) => ({ id: cleanId(v.id, "条件の値の id"), text: String(v.text ?? ""), ...cleanRef(v) })),
                               target: Array.isArray(c.target) ? c.target.map(String) : "all",
                               h: Number.isFinite(c.h) ? c.h : HUES[i % HUES.length] });
// 見出しの段の順：知らない id を除き、抜けている条件と項目の段を足す
export function cleanOrder(order, conds) {
  const ids = new Set([ITEM, ...conds.map((c) => c.id)]);
  const out = [...new Set((order || []).map(String).filter((d) => ids.has(d)))];
  for (const d of ids) if (!out.includes(d)) out.push(d);
  return out;
}
// 作業ファイル（.warp。LOCAL_FORMAT）かアップロード形式（UPLOAD_FORMAT）を読んで、表（state の形）にする。読めなければ理由を投げる
export function readProject(obj) {
  if (obj.format === UPLOAD_FORMAT) return fromUpload(obj);
  if (obj.format !== LOCAL_FORMAT || obj.version !== 5) throw new Error("このバージョンのアプリで保存したJSONではありません");
  const rows = Array.from({ length: Math.max(1, obj.rowCount || 0) }, () => ({}));
  for (const rec of obj.records || []) {
    if (!KEY_RE.test(String(rec.col))) continue; // 列のキーの形でないものは読まない
    while (rows.length < rec.row) rows.push({}); rows[rec.row - 1][String(rec.col)] = String(rec.value);
  }
  const conds = (obj.conds || []).map(cleanCond);
  return { title: obj.title || "", project: obj.project, tags: obj.tags, period: obj.period, attrs: (obj.attrs || []).map(cleanAttr), items: (obj.items || []).map(cleanItem), conds,
           order: cleanOrder(obj.order, conds), excluded: (obj.excluded || []).map(String).filter((k) => KEY_RE.test(k)), rows };
}
// 新しい表・読み込んだ表に付ける（id は読み込んだものを引き継ぐ）。データの情報（プロジェクト・タグ）がなければ空で入れる
export function newTable(st, id = "") {
  st.id = id; st.key = newUuid();
  st.project = cleanProject(st.project); st.tags = cleanTags(st.tags); st.period = readPeriod(st.period);
  return st;
}
// 入口と違う形式のファイルを渡されたときの案内（UPLOAD_FORMAT は起動のときに共通の部品から入るので、使うときに組み立てる）
export const wrongFormat = (format, got) =>
  format === LOCAL_FORMAT && got === UPLOAD_FORMAT ? "アップロード用のファイルです。「読み込む → サーバーから」で読み込んでください"
  : format === UPLOAD_FORMAT && got === LOCAL_FORMAT ? "作業ファイルです。「読み込む → 作業ファイルから」で読み込んでください" : "";
