/*
 * Warp Lab：横持ちの表の取り込み：貼り付けた表の見出しの推測（guessImport）と、表への組み立て（buildImport）。画面には触らない。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { NA, isNumeric } from "../../shared/long.js";
import { clean, normalizeValue, parseTsv, toHalfNum } from "./values.js";
import { HUES, ITEM, allColumns, applies, colKey, mkAttr, mkCond, mkItem, mkVal } from "./table.js";

/*
 * 横持ちの表の取り込み
 * Excel などで作った横持ちの表（見出しが複数段・セルの結合あり）を貼り付けると、行属性・項目・条件と値に分けて新しい表にする。
 * 貼り付けた文字はタブ区切り（表計算ソフトからのコピー）か CSV の文字かを自動で見分ける（detectSep）。
 *   guessImport : 見出しの行数（H）・左右の行属性の列数（L・R）・見出しの各行の役割（roles）を推測する
 *   buildImport : 決めた設定で表（state）を作る。取り込めない理由は errors に入れる。画面に触らないので、テストから呼べる
 * 結合したセルは左上だけに値が入って貼り付けられる。空のセルは、上の行が続いている範囲の中だけ左から埋める（fillHead）。
 * 項目の行のセルが空なら、上の行から縦に結合した見出し（例: 条件の掛からない体重）とみなして、上の行の値を項目名にする */
export const NA_LIKE = /^(na|n\/a|#n\/a)$/i;     // 欠測とみなす文字（数値の項目だけ）
export const isNumLike = (v) => isNumeric(toHalfNum(v).trim()) || NA_LIKE.test(v.trim());
export const colName = (c) => { let s = ""; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; }; // 0 → A（表計算ソフトの列名）
export const UNIT_RE = /^(.*?)\s*[（(［\[]\s*([^()（）［］\[\]]*?)\s*[)）\]］]$/;
export const splitUnit = (t) => { const m = UNIT_RE.exec(t); return m && m[1] ? { name: m[1], unit: m[2] } : { name: t, unit: "" }; }; // 「草丈 (cm)」→ 草丈・cm
// 単位の行のセル：括弧で囲んであればほどく（「(cm)」→ cm）
export const unwrapUnit = (t) => /^[（(［\[]\s*(.*?)\s*[)）\]］]$/.exec(t)?.[1] ?? t;
// 単位らしい見出し：括弧で囲んだもの（(cm)）か、よく使う単位・助数詞を / などでつないだもの（cm・mg/100g・°Brix・µmol/m2/s・g/株）。単位の行の推測に使う。
// 先頭に数字のあるもの（25℃）は条件の値なので、単位とみなさない。名前に使われやすい英字（pH・SPAD・Brix）も単位にしない
export const UNIT_BASE = "(?:[kcmµμnd]?(?:m|g|L|l|mol|Pa|W|J|cal|lx)|[mµμ]?[MS]|dS|min|s|h|ha|a|t|ppm|ppb|%|％|‰|℃|°C|°F|°Brix|%Brix|°|lux|個|本|枚|粒|株|果|花|房|節|葉|日|時間|分|秒|回|点|匹|頭|羽|段|割|倍|円)(?:\\^?-?\\d|[²³]|⁻¹)?";
export const UNIT_LIKE = new RegExp(`^(?!\\d)${UNIT_BASE}(?:\\s*[/・·]\\s*\\d*${UNIT_BASE}|\\s+${UNIT_BASE})*$`);
export const isUnitLike = (t) => /^[（(［\[].*[)）\]］]$/.test(t) || (UNIT_LIKE.test(t) && !/^[MS]$/.test(t));
// 貼り付けた文字・CSV を、前後の空白を取った長方形の表にする（すべて空の行と、右端の空の列は除く）
export function importGrid(text, sep = "\t") {
  const rows = parseTsv(text, sep).map((r) => r.map((x) => clean(x))).filter((r) => r.some(Boolean));
  const nc = Math.max(0, ...rows.map((r) => { let k = r.length; while (k && !r[k - 1]) k--; return k; }));
  return rows.map((r) => Array.from({ length: nc }, (_, c) => r[c] ?? ""));
}
export function guessImport(grid) {
  const n = grid.length, nc = grid[0]?.length ?? 0;
  if (n < 2 || nc < 1) return { H: 1, L: 0, R: 0, roles: ["item"], names: [""] };
  // 下半分の行は値の行とみなす。数値でない値の多い列が、左端・右端から続く間は行属性
  const sure = grid.slice(Math.floor(n / 2));
  const frac = (c) => { const vs = sure.map((r) => r[c]).filter(Boolean); return vs.length ? vs.filter(isNumLike).length / vs.length : null; };
  const textCol = (c) => { const f = frac(c); return f != null && f < 0.5; };
  let L = 0; while (L < nc - 1 && textCol(L)) L++;
  let R = 0; while (L + R < nc - 1 && textCol(nc - 1 - R)) R++;
  // 見出しの行：左の行属性がすべて空の行か、数値の列に数値でない値がある行。どちらでもない最初の行から下が値
  const numCols = []; for (let c = L; c < nc - R; c++) if (!textCol(c)) numCols.push(c);
  let H = 0;
  while (H < n - 1) {
    const r = grid[H], attrEmpty = L > 0 && r.slice(0, L).every((x) => !x), textVal = numCols.some((c) => r[c] && !isNumLike(r[c]));
    if (!attrEmpty && !textVal) break;
    H++;
  }
  H = Math.max(1, H);
  return { H, L, R, ...guessRoles(grid, H, L, R) };
}
// 見出しの各行の役割：値の列がすべて単位らしい行を単位（cm・g/株。最初の1行だけ）、
// ほかのうち数字を含まない見出しの多い行を項目（草丈・葉数）、残りを条件（25℃・反復 1）。値の列が空の行は使わない
export function guessRoles(grid, H, L, R) {
  const nc = grid[0].length, vals = (r) => grid[r].slice(L, nc - R).filter(Boolean);
  const score = (r) => { const vs = vals(r); return vs.length ? vs.filter((v) => !/\d/.test(v)).length / vs.length : -1; };
  const unitLike = Array.from({ length: H }, (_, r) => vals(r).length > 0 && vals(r).every(isUnitLike));
  let unit = H > 1 ? unitLike.indexOf(true) : -1;
  const pickItem = (skip) => {
    let item = -1, best = 0;
    for (let r = 0; r < H; r++) { if (skip(r)) continue; const s = score(r); if (s > best) { best = s; item = r; } }
    if (item < 0) for (let r = H - 1; r >= 0; r--) if (!skip(r) && score(r) >= 0) { item = r; break; }
    return item;
  };
  let item = pickItem((r) => unitLike[r]);
  if (item < 0) { item = pickItem(() => false); unit = -1; } // 全部の行が単位らしいときは、単位の行とみなさない
  return { roles: Array.from({ length: H }, (_, r) => r === item ? "item" : r === unit ? "unit" : score(r) < 0 ? "skip" : "cond"), names: Array(H).fill("") };
}
// 見出しの結合を埋める。head: 埋めた見出し、filled: 埋めたセル（"行,列"）
export function fillHead(grid, o) {
  const nc = grid[0].length, head = grid.slice(0, o.H).map((r) => [...r]), filled = new Set();
  for (let r = 0; r < o.H; r++) for (let c = o.L + 1; c < nc - o.R; c++) {
    if (head[r][c] || !head[r][c - 1]) continue;
    if (grid.slice(0, r).some((row) => row[c])) continue; // 上の行で新しい見出しが始まる列は、左とは別の範囲
    head[r][c] = head[r][c - 1];
    filled.add(r + "," + c);
  }
  const it = o.roles.indexOf("item");
  if (it >= 0) for (let c = o.L; c < nc - o.R; c++) {
    if (head[it][c]) continue;
    for (let r = it - 1; r >= 0; r--) if (grid[r][c] && o.roles[r] !== "unit") { head[it][c] = grid[r][c]; head[r][c] = ""; filled.add(it + "," + c); break; }
  }
  return { head, filled };
}
// o: { H, L, R, roles: ["item" | "unit" | "cond" | "skip"], names: [条件の名前], title }
// 単位の行があれば、その行のセルを単位にする（空なら項目名の括弧の単位。それもなければ、同じ項目名のほかの列の単位）
export function buildImport(grid, o) {
  const errors = [], warns = [], n = grid.length, nc = grid[0]?.length ?? 0, { H, L, R } = o;
  const vcs = []; for (let c = L; c < nc - R; c++) vcs.push(c);
  if (!vcs.length) errors.push("値の列がありません（行属性の列を減らしてください）");
  if (H >= n) errors.push("値の行がありません（見出しの行を減らしてください）");
  if (errors.length) return { errors, warns };
  const { head } = fillHead(grid, o);
  const itemRow = o.roles.indexOf("item"), condRows = o.roles.flatMap((x, r) => x === "cond" ? [r] : []);
  // 行属性：見出しの一番下の空でないセルを名前にする
  const attrName = (c) => { for (let r = H - 1; r >= 0; r--) if (grid[r][c]) return grid[r][c]; return `${colName(c)}列`; };
  const attrCols = [...Array.from({ length: L }, (_, i) => i), ...Array.from({ length: R }, (_, i) => nc - R + i)];
  const attrs = attrCols.map((c, i) => mkAttr(attrName(c), i < L ? "left" : "right"));
  const conds = condRows.map((r, i) => mkCond(clean(o.names[r] ?? "") || `条件${i + 1}`, [], [], false, HUES[i % HUES.length]));
  // 値の列ごとに、項目と条件の値を決める
  const items = [], itemOf = new Map(), cols = [], unitRow = o.roles.indexOf("unit");
  const named = vcs.flatMap((c) => {
    const label = itemRow >= 0 ? head[itemRow][c] : "測定値";
    if (!label) { errors.push(`${colName(c)}列の項目名が空です（見出しの行と役割を確かめてください）`); return []; }
    const s = splitUnit(label), u = unitRow >= 0 ? unwrapUnit(head[unitRow][c]) : "";
    return [{ c, name: s.name, unit: u || s.unit }];
  });
  // 単位が空の列：同じ項目名の列の単位が1つに決まれば、それを使う（単位のセルを項目ごとに1つだけ書いた表）
  if (unitRow >= 0) for (const x of named) if (!x.unit) {
    const us = [...new Set(named.filter((y) => y.name === x.name && y.unit).map((y) => y.unit))];
    if (us.length === 1) x.unit = us[0];
  }
  for (const { c, name, unit } of named) {
    const key = name + "\u0001" + unit;
    if (!itemOf.has(key)) { const it = mkItem(name, unit); itemOf.set(key, it); items.push(it); }
    const cv = {};
    condRows.forEach((r, i) => {
      const v = head[r][c], cd = conds[i];
      if (!v) return;
      cv[cd.id] = cd.values.find((x) => x.text === v) || (cd.values.push(mkVal(v)), cd.values.at(-1));
    });
    cols.push({ c, item: itemOf.get(key), cv });
  }
  // 条件が掛かる項目：その項目のどれかの列に値がある。同じ項目の中で、値のある列とない列が混ざっていたら決められない
  for (const it of items) {
    const mine = cols.filter((x) => x.item === it);
    for (const cd of conds) {
      const miss = mine.filter((x) => !(cd.id in x.cv));
      if (miss.length === mine.length) continue;
      if (miss.length) errors.push(`「${it.name}」の列のうち、${miss.map((x) => colName(x.c) + "列").join("・")}に「${cd.name}」の値がありません`);
      cd.target.push(it.id);
    }
  }
  if (errors.length) return { errors, warns };
  for (const cd of conds) if (items.every((it) => cd.target.includes(it.id))) cd.target = "all";
  const used = conds.filter((cd) => cd.values.length);
  const order = o.roles.flatMap((x, r) => x === "item" ? [ITEM] : x === "cond" && conds[condRows.indexOf(r)].values.length ? [conds[condRows.indexOf(r)].id] : []);
  if (itemRow < 0) order.push(ITEM);
  const st = { title: o.title || "", attrs, items, conds: used, order, excluded: [], rows: [] };
  // 列のキー（allColumns と同じ作り：その項目に掛かる条件を、state.conds の順に）
  const seen = new Map();
  for (const x of cols) {
    x.key = colKey(x.item.id, used.filter((cd) => applies(cd, x.item)).map((cd) => [cd.id, x.cv[cd.id].id]));
    if (seen.has(x.key)) errors.push(`${colName(seen.get(x.key))}列と${colName(x.c)}列は、項目も条件もまったく同じです`);
    else seen.set(x.key, x.c);
  }
  if (errors.length) return { errors, warns };
  // 入力の種類：値が数値（と NA）だけの項目は数値、ほかは文字列
  const data = grid.slice(H);
  for (const it of items) it.type = cols.filter((x) => x.item === it).flatMap((x) => data.map((r) => r[x.c])).filter(Boolean).every(isNumLike) ? "number" : "text";
  st.rows = data.map((r) => {
    const row = {};
    attrs.forEach((a, i) => { if (r[attrCols[i]]) row[a.id] = r[attrCols[i]]; });
    for (const x of cols) {
      let v = r[x.c];
      if (!v) continue;
      if (x.item.type === "number" && NA_LIKE.test(v)) v = NA;
      v = normalizeValue(x.item, v);
      if (v !== "") row[x.key] = v;
    }
    return row;
  });
  st.excluded = allColumns(st).map((c) => c.id).filter((k) => !seen.has(k)); // 元の表になかった組み合わせは「測らない組み合わせ」
  if (!L) warns.push("左側の行属性がありません。行を見分ける列（個体ID など）があれば、左の行属性の列に含めてください");
  const values = st.rows.reduce((s, r) => s + cols.filter((x) => x.key in r).length, 0);
  return { state: st, errors, warns, stats: { attrs: attrs.length, items: items.length, conds: used.length, cols: cols.length, rows: st.rows.length, values } };
}
/* 貼り付けた文字の区切り。Excel などの表計算ソフトからのコピーはタブ区切りなので、タブがあればタブ区切り。
 * タブがなく、カンマで2列以上に分かれる行が半分以上あれば CSV（テキストエディタなどからコピーした CSV）。どちらでもなければタブ区切り（1列の表） */
export function detectSep(text) {
  if (text.includes("\t")) return "\t";
  const rows = parseTsv(text, ",").filter((r) => r.some((x) => x.trim()));
  return rows.length && rows.filter((r) => r.length >= 2).length >= rows.length / 2 ? "," : "\t";
}
