/*
 * Weft Lab の「つなぐ」処理。画面に依存しない（テストからそのまま呼ぶ）。VISION.md の「使うアプリ（Weft Lab）の仕様 → つなぎ方」。
 *
 * データセット（readUpload の形）：{ id, title, fileName, savedAt, on, columns: [{ name, role }], rows }
 *   on が false のものは一覧に残したまま、つながない。
 * そろえ方（align）：元のデータは書き換えず、つないだデータの中だけで名前と型を変える
 *   cols   ：{ 元の列名 → そろえた名前 }（行属性・条件の列。つないだ表では、どちらも「分類の列」）
 *   items  ：{ 項目名 + SEP + 単位 → そろえた項目名 }（単位は変えない。項目は「項目と単位」の組で1つ）
 *   values ：{ そろえたあとの列名 + SEP + 元の値 → そろえた値 }
 *   types  ：{ そろえたあとの項目名 + SEP + 単位 → 型 }（その項目の値をこの型として扱う。読めない値は NA にする）
 *   既にある名前にそろえると、1つにまとまる。
 *
 * つないだ表の列：データセット・行番号・分類の列（出てきた順）・項目・値・単位・型
 *   外部の DB の ID の列（role: key。Warp Lab で連携したデータだけが持つ）も、分類の列として積む（名前をそろえる対象にはしない）。
 *   縦持ちのまま縦に積む。行を区別する鍵は「データセット＋行番号」。
 *   一部のデータセットにしかない分類の列は、ほかのデータセットの行では null（NA）。「列がない」は「どのデータセットにどの列があるか」で分かる。
 */
import { DATASET_COL, ROWNO, ITEM_COL, VALUE_COL, UNIT_COL, TYPE_COL, RESERVED, TYPE_NAMES, readableAs } from "../shared/long.js";

export const SEP = "\u0001";
export const emptyAlign = () => ({ cols: {}, items: {}, values: {}, types: {} });
export const itemKey = (name, unit) => name + SEP + unit;
const idx = (d, role) => d.columns.findIndex((c) => c.role === role);
// 分類の列の添字。withKey なら外部の DB の ID の列も含める（つなぐときは含め、名前をそろえる表には出さない）
const classIdx = (d, withKey = false) => d.columns.map((c, i) => (c.role === "attr" || c.role === "cond" || (withKey && c.role === "key") ? i : -1)).filter((i) => i >= 0);
const str = (v) => (v == null ? v : String(v));

// 「データセット」の列に入れる値（表示用）。id は先頭8文字
export const datasetLabel = (d) => `${d.title || "（表題なし）"} | ${d.fileName || "（ファイル名なし）"} | ${d.id.slice(0, 8)}`;

// そろえたあとの名前・値
export const colName = (a, n) => a.cols[n] || n;
export const itemName = (a, n, u) => a.items[itemKey(n, u)] || n;
export const valueOf = (a, col, v) => (v == null || v === "" ? v : a.values[col + SEP + v] ?? v);

/* そろえ方を1つ変える。to が空か元と同じなら外す。決まった列の名前にはそろえない（理由を投げる） */
export function setAlign(a, kind, key, to) {
  const t = String(to ?? "").trim();
  const from = kind === "items" ? key.split(SEP)[0] : kind === "values" ? key.split(SEP)[1] : kind === "cols" ? key : null;
  if (kind === "types") {
    if (t && !TYPE_NAMES.includes(t)) throw new Error(`型「${t}」はありません`);
    if (t) a.types[key] = t; else delete a.types[key];
    return;
  }
  if (kind === "cols" && t && RESERVED.includes(t)) throw new Error(`「${t}」は決まった列の名前なので、分類の列の名前には使えません`);
  if (!t || t === from) delete a[kind][key]; else a[kind][key] = t;
}

/* つなぐ。戻り値
 *   header  ：列名の並び
 *   rows    ：つないだ縦持ちの行（header と同じ並び）
 *   rowDs   ：各行がどのデータセット（datasets の添字）から来たか
 *   classCols：分類の列（そろえたあとの名前、出てきた順）
 *   colsOf  ：データセット（添字）ごとの、持っている分類の列の名前
 *   converted：型を変えて読めずに NA にした値 [{ ds, rowNo, item, unit, value, type }]
 *   problems：そろえ方で起きた食い違い（同じデータセットの2つの列を1つの名前にそろえた、など）
 *   keyCols ：分類の列のうち、外部の DB の ID の列の名前
 *   follow  ：{ 列の名前 → 付いている先の列の名前 }。外部の DB の ID の列が、どの列の横に付いているか（項目なら「項目」、条件ならそろえたあとの条件の名前）。
 *             その列の値で決まるので、weft.py の wide() は、付いている先が項目か横に広げる条件なら、行の組に入れない */
export function joinData(datasets, a) {
  const on = datasets.map((d, i) => [d, i]).filter(([d]) => d.on !== false);
  const classCols = [], colsOf = {}, problems = [], keyCols = [], follow = {};
  for (const [d, i] of on) {
    const seen = new Map();
    colsOf[i] = [];
    for (const ci of classIdx(d, true)) {
      const n = colName(a, d.columns[ci].name);
      if (seen.has(n)) { problems.push(`「${d.title}」の列「${seen.get(n)}」と「${d.columns[ci].name}」が、どちらも「${n}」になります（あとの列は使いません）`); continue; }
      seen.set(n, d.columns[ci].name);
      colsOf[i].push(n);
      if (!classCols.includes(n)) classCols.push(n);
      if (d.columns[ci].role === "key" && !keyCols.includes(n)) keyCols.push(n);
      const of = d.columns[ci].of;
      if (d.columns[ci].role === "key" && of && !(n in follow)) follow[n] = of === ITEM_COL ? ITEM_COL : colName(a, of);
    }
  }
  const header = [DATASET_COL, ROWNO, ...classCols, ITEM_COL, VALUE_COL, UNIT_COL, TYPE_COL];
  const rows = [], rowDs = [], converted = [];
  for (const [d, i] of on) {
    const label = datasetLabel(d), iRow = idx(d, "row"), iItem = idx(d, "item"), iVal = idx(d, "value"), iUnit = idx(d, "unit"), iType = idx(d, "type");
    // この データセットの分類の列が、つないだ表のどの列に入るか（重なった名前のあとの列は使わない）
    const place = new Map(), used = new Set();
    for (const ci of classIdx(d, true)) {
      const n = colName(a, d.columns[ci].name);
      if (used.has(n)) continue;
      used.add(n);
      place.set(ci, 2 + classCols.indexOf(n));
    }
    for (const r of d.rows) {
      const out = new Array(header.length).fill(null);
      out[0] = label;
      out[1] = r[iRow];
      for (const [ci, at] of place) out[at] = valueOf(a, header[at], str(r[ci]));
      const unit = str(r[iUnit]) ?? "", name = itemName(a, str(r[iItem]) ?? "", unit);
      let value = str(r[iVal]), type = str(r[iType]) ?? "";
      const want = a.types[itemKey(name, unit)];
      if (want && want !== type) {
        if (!readableAs(want, value)) { converted.push({ ds: i, rowNo: r[iRow], item: name, unit, value, type: want }); value = null; }
        type = want;
      }
      const k = header.length;
      out[k - 4] = name; out[k - 3] = value; out[k - 2] = unit; out[k - 1] = type;
      rows.push(out); rowDs.push(i);
    }
  }
  return { header, rows, rowDs, classCols, colsOf, converted, problems, keyCols, follow };
}

/* 名前をそろえる画面の材料。名前ごとに、どのデータセット（添字）に何行あるか（値の入っている行）と、そろえたあとの名前が
 * いくつのデータセットにあるか（covered）。数えるのは使うデータセットだけ */
export function nameTable(datasets, a) {
  const on = datasets.map((d, i) => i).filter((i) => datasets[i].on !== false);
  const zero = () => datasets.map(() => 0);
  const cols = new Map(), items = new Map(), values = new Map();
  const finalCols = new Map(), finalItems = new Map(), finalVals = new Map(); // そろえたあとの名前 → データセットの集合
  const add = (map, key, make, i, n = 1) => { if (!map.has(key)) map.set(key, make()); map.get(key).has[i] += n; };
  const mark = (map, key, i) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(i); };
  for (const i of on) {
    const d = datasets[i], iItem = idx(d, "item"), iUnit = idx(d, "unit");
    for (const ci of classIdx(d)) {
      const n = d.columns[ci].name, fn = colName(a, n);
      const cnt = d.rows.filter((r) => r[ci] != null).length;
      add(cols, n, () => ({ n, has: zero() }), i, cnt);
      mark(finalCols, fn, i);
      for (const r of d.rows) {
        const v = str(r[ci]);
        if (v == null || v === "") continue;
        add(values, fn + SEP + v, () => ({ col: fn, n: v, has: zero() }), i);
        mark(finalVals, fn + SEP + valueOf(a, fn, v), i);
      }
    }
    for (const r of d.rows) {
      const n = str(r[iItem]) ?? "", u = str(r[iUnit]) ?? "";
      add(items, itemKey(n, u), () => ({ n, u, has: zero() }), i);
      mark(finalItems, itemKey(itemName(a, n, u), u), i);
    }
  }
  const N = on.length;
  // final：そろえたあとの名前（項目は 名前 + SEP + 単位）。covered：それを持つデータセットの数
  const colRows = [...cols.values()].map((x) => { const f = colName(a, x.n); return { ...x, to: a.cols[x.n] || "", final: f, covered: finalCols.get(f).size, of: N }; });
  const itemRows = [...items.values()].map((x) => {
    const f = itemKey(itemName(a, x.n, x.u), x.u);
    return { ...x, to: a.items[itemKey(x.n, x.u)] || "", final: f, covered: finalItems.get(f).size, of: N };
  });
  // 列の値は、そろえたあとの列ごとにまとめる。その列を持つデータセットの数を母数にする
  const valGroups = new Map();
  for (const x of values.values()) {
    if (!valGroups.has(x.col)) valGroups.set(x.col, []);
    const k = x.col + SEP + x.n;
    valGroups.get(x.col).push({ ...x, to: a.values[k] || "", covered: finalVals.get(x.col + SEP + valueOf(a, x.col, x.n))?.size || 0, of: finalCols.get(x.col)?.size || 0 });
  }
  return { cols: colRows, items: itemRows, values: [...valGroups].map(([col, vals]) => ({ col, vals })), of: N };
}

/* 型をそろえる画面の材料。そろえたあとの項目（項目と単位）ごとに、データセットごとの型と件数。
 * 型が2つ以上あるか、型を決めたものだけを返す */
export function typeTable(datasets, a) {
  const map = new Map();
  datasets.forEach((d, i) => {
    if (d.on === false) return;
    const iItem = idx(d, "item"), iUnit = idx(d, "unit"), iType = idx(d, "type"), iVal = idx(d, "value");
    for (const r of d.rows) {
      const u = str(r[iUnit]) ?? "", n = itemName(a, str(r[iItem]) ?? "", u), k = itemKey(n, u), t = str(r[iType]) ?? "";
      if (!map.has(k)) map.set(k, { key: k, n, u, per: new Map() });
      const per = map.get(k).per;
      if (!per.has(i)) per.set(i, new Map());
      const byType = per.get(i);
      if (!byType.has(t)) byType.set(t, { count: 0, samples: new Set() });
      const e = byType.get(t), v = str(r[iVal]);
      e.count++;
      if (v != null && v !== "" && e.samples.size < 6) e.samples.add(v);
    }
  });
  const out = [];
  for (const x of map.values()) {
    const types = new Set([...x.per.values()].flatMap((m) => [...m.keys()]));
    const want = a.types[x.key] || "";
    if (types.size < 2 && !want) continue;
    out.push({ key: x.key, n: x.n, u: x.u, want, types: [...types],
               per: [...x.per].map(([ds, m]) => ({ ds, types: [...m].map(([type, e]) => ({ type, count: e.count, samples: [...e.samples] })) })) });
  }
  return out;
}

/* まだそろえていない数（見出しの印に出す）
 *   names：一部のデータセットにしかない列の名前と項目（そろえたあと）
 *   types：型が混ざったままの項目 */
export function pendingCounts(datasets, a) {
  const t = nameTable(datasets, a);
  const part = (rows) => new Set(rows.filter((x) => x.covered < x.of).map((x) => x.final)).size;
  return { names: part(t.cols) + part(t.items), types: typeTable(datasets, a).filter((x) => !x.want).length };
}

/* 縦持ちで確認の絞り込み（画面で見るためだけ。つないだ表そのものは変えない）。合う行の添字を返す。
 *   f.ds：データセットの id、f.item：項目と単位（itemKey）、f.col と f.val：分類の列とその値（NA は NA_VAL）、
 *   f.state：値が "na"（NA）・"blank"（未入力）・"value"（値がある）。空のものは絞らない */
export const NA_VAL = "\u0000NA";
export function filterLong(j, datasets, f) {
  const n = j.header.length, ci = f.col ? j.header.indexOf(f.col) : -1;
  const out = [];
  for (let k = 0; k < j.rows.length; k++) {
    const r = j.rows[k];
    if (f.ds && datasets[j.rowDs[k]]?.id !== f.ds) continue;
    if (f.item && itemKey(r[n - 4], r[n - 2]) !== f.item) continue;
    if (ci >= 0 && f.val !== "" && f.val != null && (r[ci] === null ? NA_VAL : r[ci]) !== f.val) continue;
    const v = r[n - 3];
    if (f.state === "na" && v !== null) continue;
    if (f.state === "blank" && v !== "") continue;
    if (f.state === "value" && (v === null || v === "")) continue;
    out.push(k);
  }
  return out;
}
/* データセットを from から to の位置へ動かす（to は動かす前の並びでの「この前に入れる」位置。末尾は length） */
export function moveItem(list, from, to) {
  if (to === from || to === from + 1) return false;
  const [x] = list.splice(from, 1);
  list.splice(to > from ? to - 1 : to, 0, x);
  return true;
}
