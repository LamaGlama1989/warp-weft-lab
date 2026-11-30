/*
 * Warp Lab：縦持ちデータ：表から縦持ちデータ（columns・rows）を作る（toLong）。縦持ちのタブ・CSV・アップロード形式・集計・グラフは、すべてこれから作る。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { ITEM_COL, ROWNO, TYPE_COL, UNIT_COL, VALUE_COL } from "../../shared/long.js";
import { TYPES, colType, hasData } from "./values.js";
import { ITEM } from "./table.js";

/*
 * 縦持ちデータ（1つの値が1行）
 * 縦持ちのタブ・CSV・アップロード形式・集計・グラフは、すべてこの1つの縦持ちデータから作る。
 * 集計とグラフは、ここから先は多重ヘッダの構造を見ない（決まった列の名前と、それ以外の「分類の列」だけで動く）。
 * 列の並び：行番号・左の行属性・項目より上の条件・項目・項目より下の条件・値・単位・型・右の行属性
 *   （条件と項目は、表の見出しの段の順。集計で横に並べる表を作るとき、この順で見出しを積む）
 * 値のある行（何か入っている行）× 表の値の列。値の入っていないセル（未入力）も行にする。
 * セルの中身：行属性と値は入力のまま（未入力は ""、欠測は NA の印）。その項目に掛からない条件は null。
 * 外部の DB の ID の列（role: key）：連携した列の横に足す。ID がない・連携していない行は ""、掛からない条件の ID は null。
 * columns[].src は、この画面の中だけで使う元の行属性・条件（色分けなど）。外へ出すときは外す */
export function toLong(st, model, ctx) {
  const { leftAttrs, rightAttrs, measures, condCols } = model;
  const ii = st.order.indexOf(ITEM), above = condCols.filter((c) => st.order.indexOf(c.id) < ii), below = condCols.filter((c) => !above.includes(c));
  const attrCol = (a) => ({ name: a.label.trim(), role: "attr", src: a }), condCol = (c) => ({ name: c.name.trim(), role: "cond", src: c });
  // 外部の DB の ID の列：連携した項目があれば「項目」の列の横に、連携した条件があればその条件の列の横に足す
  const keyCol = (d, of) => ({ name: d.key.column, role: "key", db: d.id, of });
  const iDbs = ctx.itemDbs.filter((d) => st.items.some((it) => it.db === d.id));
  const cDb = (c) => (c.db && ctx.condDbs.find((d) => d.id === c.db)) || null;
  const condCols2 = (list) => list.flatMap((c) => cDb(c) ? [condCol(c), keyCol(cDb(c), c.name.trim())] : [condCol(c)]);
  const columns = [{ name: ROWNO, role: "row" }, ...leftAttrs.map(attrCol), ...condCols2(above), { name: ITEM_COL, role: "item" }, ...iDbs.map((d) => keyCol(d, ITEM_COL)),
    ...condCols2(below), { name: VALUE_COL, role: "value" }, { name: UNIT_COL, role: "unit" }, { name: TYPE_COL, role: "type" }, ...rightAttrs.map(attrCol)];
  const rows = [];
  st.rows.forEach((r, ri) => {
    if (!hasData(r)) return; // 何も入っていない行（入力待ちの空の行）は入れない
    const left = leftAttrs.map((a) => r[a.id] ?? ""), right = rightAttrs.map((a) => r[a.id] ?? "");
    // 条件の値（掛からない条件は null）。連携した条件は ID も（ID がなければ ""）
    const cv = (col, c) => { const v = col.cv[c.id]; return cDb(c) ? [v?.text.trim() ?? null, v ? v.ref ?? "" : null] : [v?.text.trim() ?? null]; };
    for (const col of measures)
      rows.push([ri + 1, ...left, ...above.flatMap((c) => cv(col, c)), col.item.name.trim(), ...iDbs.map((d) => col.item.db === d.id ? col.item.ref ?? "" : ""),
                 ...below.flatMap((c) => cv(col, c)), r[col.id] ?? "", col.item.unit.trim(), TYPES[colType(col)].name, ...right]);
  });
  return { columns, rows };
}
