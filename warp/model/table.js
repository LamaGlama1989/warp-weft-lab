/*
 * Warp Lab：表の構造：行属性・項目・条件の作り方、項目 × 条件の値から作る表の列（allColumns）と列のキー、見出しの段、値を整える（trimAll）。表（st。app.js の state の形）は引数で受け取る。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { isEmpty, itemLabel } from "../../shared/long.js";
import { clean, fixMsg } from "./values.js";

export const ITEM = "ITEM";           // st.order の中で項目の段を表す印
export const HUES = [24, 330, 262, 192, 145, 45, 0, 222]; // 条件の色相（作った順に割り当てる）
export const newUuid = () => crypto.randomUUID?.() ?? "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
  (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

export let idSeq = 0;
export const newId = () => "n" + Date.now().toString(36) + (idSeq++).toString(36);
export const mkAttr = (label, side = "left") => ({ id: newId(), label, side });
export const mkItem = (name, unit = "", type = "number", options) => ({ id: newId(), name, unit, type, ...(options ? { options } : {}) });
export const mkVal = (text) => ({ id: newId(), text });
export const mkCond = (name, texts, target = "all", show = true, h = HUES[0]) => ({ id: newId(), name, show, values: texts.map(mkVal), target, h });
// まだ使っていない色相（使い切ったら順に繰り返す）
export function freeHue(st) {
  const used = new Set(st.conds.map((c) => c.h));
  return HUES.find((h) => !used.has(h)) ?? HUES[st.conds.length % HUES.length];
}
export const blankRows = (n = 5) => Array.from({ length: n }, () => ({}));

export function emptyState() {
  // 行属性と項目は、未入力の欄を1つずつ用意しておく
  return { title: "", project: { name: "" }, tags: [], period: null, attrs: [mkAttr("")], items: [mkItem("")], conds: [], order: [ITEM], excluded: [], rows: blankRows() };
}
/* テンプレートは組織の設定（../site/site.json の templates）に作業ファイルとして置いたものだけ。本体には持たない（renderTplList）。
 * 組織の設定がなければ、「新しく作る」は白紙からと作業ファイルからだけになる */
// 構造（行属性・項目・条件・見出しの段・測らない組み合わせ）と行の数を残し、値をすべて空にする。n は行の数（既定は元の表の行の数。行がなければ5行）。
// データの情報（名前・プロジェクト・タグ）は keepMeta のときだけ残す：
//   組織のテンプレート：空にする。テンプレートは多くの人がいろいろな目的で使い回すので、元の情報のまま別のデータを上げてしまわないように
//   作業ファイルから作る：引き継ぐ（自分の作業の続きの、別のデータを作ることが多い）
export const fromTemplate = (st, n = st.rows.length || 5, { keepMeta = false } = {}) => ({ ...JSON.parse(JSON.stringify({ ...st, rows: [] })),
  ...(keepMeta ? {} : { title: "", project: { name: "" }, tags: [], period: null }), rows: blankRows(n) });

// テスト用の入力済みの表
export function sampleState() {
  // 草丈は温度 × 反復ごと、葉数は温度ごとに測った表。測定値はすべて入力済み
  const h = mkItem("草丈", "cm"), n = mkItem("葉数", "枚");
  const temp = mkCond("温度", ["25℃", "30℃"], "all", true, HUES[0]);
  const rep = mkCond("反復", ["1", "2"], [h.id], false, HUES[1]);
  const attrs = [mkAttr("個体ID"), { ...mkAttr("処理区"), type: "choice", options: ["対照", "施肥"] }, mkAttr("備考", "right")];
  const st = { title: "温度条件ごとの草丈と葉数", attrs, items: [h, n], conds: [temp, rep], order: [temp.id, ITEM, rep.id], excluded: [], rows: [] };
  const cols = allColumns(st);
  const notes = { 2: "葉に食害あり", 4: "30℃で萎れ" };
  st.rows = ["A-01", "A-02", "A-03", "B-01", "B-02", "B-03"].map((id, i) => {
    const r = { [attrs[0].id]: id, [attrs[1].id]: i < 3 ? "対照" : "施肥" };
    cols.forEach((c, j) => {
      r[c.id] = c.item === h ? (11.2 + (i >= 3 ? 2.3 : 0) + j * 0.45 + ((i * 7 + j * 3) % 5) * 0.37).toFixed(1) : String(5 + ((i + j) % 4));
    });
    if (notes[i]) r[attrs[2].id] = notes[i];
    return r;
  });
  return st;
}

/* ---------- 項目・条件と列 ---------- */
export const applies = (c, it) => c.target === "all" || c.target.includes(it.id);
export const vals = (c) => c.values.filter((v) => v.text.trim()); // 空の値は無視する
export const condById = (st, id) => st.conds.find((c) => c.id === id);
export const itemById = (st, id) => st.items.find((i) => i.id === id);
export const used = (st, c) => st.items.some((it) => applies(c, it));
export const cname = (c) => c.name.trim() || "（条件）";
export const vtext = (c) => vals(c).map((v) => v.text.trim()).join("・");
export const colKey = (itemId, pairs) => itemId + "|" + pairs.map(([c, v]) => c + ":" + v).join(",");
export function parseKey(k) {
  const i = k.indexOf("|");
  if (i < 0) return null;
  const cv = {};
  for (const p of k.slice(i + 1).split(",")) if (p) { const [c, v] = p.split(":"); cv[c] = v; }
  return { item: k.slice(0, i), cv };
}
export const keyHas = (k, cid, vid) => { const p = parseKey(k); return !!p && cid in p.cv && (vid == null || p.cv[cid] === vid); };
// 条件 c を項目 itemId に掛ける／外す（すべての項目に掛かったら "all" にまとめる）
export function setApplies(st, c, itemId, on) {
  let t = c.target === "all" ? st.items.map((i) => i.id) : [...c.target];
  t = on ? [...new Set([...t, itemId])] : t.filter((x) => x !== itemId);
  c.target = st.items.length && st.items.every((i) => t.includes(i.id)) ? "all" : t;
}
// 表の値の列（測らない組み合わせも含む）。{ id: 列のキー, item, cv: { 条件id: 値 } }。見出しの段の順に並べる
export function allColumns(st) {
  const out = [];
  for (const item of st.items) {
    const cs = st.conds.filter((c) => applies(c, item) && vals(c).length);
    let combos = [{}];
    for (const c of cs) combos = combos.flatMap((m) => vals(c).map((v) => ({ ...m, [c.id]: v })));
    for (const m of combos) out.push({ id: colKey(item.id, cs.map((c) => [c.id, m[c.id].id])), item, cv: m });
  }
  const sortKey = (col) => st.order.map((d) => d === ITEM ? st.items.indexOf(col.item)
                                                           : col.cv[d] ? condById(st, d).values.indexOf(col.cv[d]) : -1);
  return out.sort((a, b) => {
    const x = sortKey(a), y = sortKey(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });
}
// 表の見出しの段（条件名の段・条件の値の段・項目の段）
export function levels(st) {
  const ls = [];
  for (const d of st.order) {
    if (d === ITEM) { ls.push({ t: "item" }); continue; }
    const c = condById(st, d);
    if (!c || !vals(c).length || !used(st, c)) continue;
    if (c.show) ls.push({ t: "cname", c });
    ls.push({ t: "cond", c });
  }
  return ls;
}
export function valueAt(col, lv) {
  switch (lv.t) {
    case "cname": return col.cv[lv.c.id] ? { k: "n", label: cname(lv.c) } : null;
    case "cond": { const v = col.cv[lv.c.id]; return v ? { k: v.id, label: v.text.trim() } : null; }
    case "item": return { k: col.item.id, label: itemLabel(col.item) };
  }
}
/* 列のキーが変わったときに、入力済みのデータを新しい列へ移す。
 * 条件を掛けた・外した・最初の値ができた・値がなくなったとき、なかった条件は「先頭の値」とみなして、古い列と新しい列を対応させる。
 * （例: 血圧に「時刻（朝・夜）」を掛けると、血圧のデータは「朝」の列へ。外すと「朝」の列のデータが血圧の列へ戻る） */
export function colSnap(st, cols) {
  return {
    cols: cols.map((c) => ({ key: c.id, item: c.item.id, cv: Object.fromEntries(Object.entries(c.cv).map(([k, v]) => [k, v.id])) })),
    first: Object.fromEntries(st.conds.map((c) => [c.id, vals(c)[0]?.id])),
  };
}
export function moveColumnData(st, prev, now) {
  const was = new Set(prev.cols.map((o) => o.key)), is = new Set(now.cols.map((n) => n.key));
  const gone = prev.cols.filter((o) => !is.has(o.key)), fresh = now.cols.filter((n) => !was.has(n.key));
  if (!gone.length) return;
  const first = (cid) => now.first[cid] ?? prev.first[cid];
  const same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((cid) => (a[cid] ?? first(cid)) === (b[cid] ?? first(cid)));
  for (const n of fresh) {
    const o = gone.find((o) => o.item === n.item && same(o.cv, n.cv));
    if (!o) continue;
    for (const r of st.rows) if (o.key in r && !(n.key in r)) { r[n.key] = r[o.key]; delete r[o.key]; }
  }
  /* 測らない組み合わせも新しい列へ引き継ぐ。条件を掛けたときは、外していた組み合わせのすべての値の列を外したままにする
   * （例: 30℃ の葉数を外していたら、反復を掛けても 30℃ の葉数は反復1・2とも外す）。条件を外したときは、先頭の値の列を外していたら外したまま */
  const ex = new Set(st.excluded), goneEx = gone.filter((o) => ex.has(o.key));
  if (!goneEx.length) return;
  const covers = (o, n) => o.item === n.item && Object.keys(o.cv).every((cid) => (n.cv[cid] ?? first(cid)) === o.cv[cid]);
  for (const o of goneEx) ex.delete(o.key);
  for (const n of fresh) if (goneEx.some((o) => covers(o, n))) ex.add(n.key);
  st.excluded = [...ex];
}
export const dataCount = (st, pred) => st.rows.reduce((s, r) => s + Object.keys(r).filter((k) => !isEmpty(r[k]) && pred(k)).length, 0);
export function purge(st, pred) { for (const r of st.rows) for (const k of Object.keys(r)) if (pred(k)) delete r[k]; }
/* 名前・値・単位・選択肢・タイトル・セルの値をすべて clean で整える（前後の空白・制御文字・表記）。
 * 直した数（n）と知らせる文（msg）を返す。入力を確定したとき（欄を離れた・構造を変えた）と、読み込んだときに呼ぶ */
export function trimAll(st) {
  const before = [];
  const fix = (o, k) => { const v = o[k]; if (typeof v !== "string") return; const c = clean(v); if (c !== v) { o[k] = c; before.push(v); } };
  const fixOpts = (x) => {
    if (!Array.isArray(x.options)) return;
    const o = [...new Set(x.options.map((v) => { const c = clean(v); if (c !== v) before.push(v); return c; }).filter(Boolean))];
    x.options = o;
  };
  fix(st, "title");
  for (const a of st.attrs) { fix(a, "label"); fixOpts(a); }
  for (const it of st.items) { if (!it.ref) fix(it, "name"); fix(it, "unit"); fixOpts(it); } // ID の付いた名前は DB の名前のまま
  for (const c of st.conds) { fix(c, "name"); for (const v of c.values) if (!v.ref) fix(v, "text"); }
  for (const r of st.rows) for (const k of Object.keys(r)) { fix(r, k); if (r[k] === "") delete r[k]; }
  return { n: before.length, msg: fixMsg(before) };
}
/* ---------- 行属性の補助 ---------- */
export const attrsOn = (st, side) => st.attrs.filter((a) => a.side === side);
export function normalizeAttrs(st) { st.attrs = [...attrsOn(st, "left"), ...attrsOn(st, "right")]; }
export function attrLoc(st, id) { const i = st.attrs.findIndex((a) => a.id === id); return i < 0 ? null : { attr: st.attrs[i], index: i }; }
