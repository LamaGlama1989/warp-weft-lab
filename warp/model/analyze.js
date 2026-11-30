/*
 * Warp Lab：解析：表から列の一覧・エラーと警告・行の識別（ID）を作る（analyzeTable）。外部の DB との連携の様子は ctx で受け取る。
 * 画面（DOM）には触らない。app.js と自動テスト（tests.js）から使う。
 */
import { DATASET_COL, ITEM_COL, ROWNO, TYPE_COL, UNIT_COL, VALUE_COL, isEmpty, isNA } from "../../shared/long.js";
import { hasData } from "./values.js";
import { ITEM, allColumns, attrsOn, cname, condById, dataCount, levels, used, vals } from "./table.js";

export function analyzeTable(st, ctx) {
  const all = allColumns(st), measures = all.filter((c) => !st.excluded.includes(c.id));
  const leftAttrs = attrsOn(st, "left"), rightAttrs = attrsOn(st, "right");
  const msgs = [], nodeErr = new Map(), itemErr = new Map(), condErr = new Map();
  const err = (map, id, text) => { if (!map.has(id)) map.set(id, text); msgs.push({ level: "e", text }); };
  const warn = (text) => msgs.push({ level: "w", text });
  const name = (t) => `「${t || "（空）"}」`;

  const taken = new Map([[ROWNO, "行番号の列"], [ITEM_COL, "項目の列"], [VALUE_COL, "値の列"], [UNIT_COL, "単位の列"], [TYPE_COL, "型の列"], [DATASET_COL, "Weft Lab でつなぐときに足す列"],
                         ...ctx.keyCols.map((k) => [k, "外部の DB の ID の列"])]);
  for (const a of st.attrs) {
    const t = a.label.trim();
    if (!t) { err(nodeErr, a.id, "名前が空の行属性があります"); continue; }
    if (taken.has(t)) err(nodeErr, a.id, `行属性${name(t)}が${taken.get(t)}と同じ名前です`); else taken.set(t, "行属性");
  }
  const condCols = st.order.filter((d) => d !== ITEM).map((d) => condById(st, d)).filter((c) => c && vals(c).length && used(st, c));
  for (const c of st.conds) {
    const t = c.name.trim(), vs = vals(c);
    if (!vs.length) { if (c.id !== ctx.selCond) warn(`条件${name(t)}に値がありません（表には出ません）`); continue; }
    if (!t) err(condErr, c.id, "名前が空の条件があります（条件の名前をクリックして付けてください）");
    else if (taken.has(t)) err(condErr, c.id, `条件${name(t)}が${taken.get(t)}と同じ名前です`);
    else taken.set(t, "条件");
    const seen = new Set();
    for (const v of vs) {
      const x = v.text.trim();
      if (seen.has(x)) err(condErr, c.id, `条件${name(t)}に同じ値${name(x)}が2つあります（縦持ちで区別できません）`);
      seen.add(x);
    }
    if (!used(st, c)) warn(`条件${name(t)}はどの項目にも掛かっていません（帯のマスをクリックして掛けます）`);
  }
  for (const it of st.items) if (!it.name.trim()) err(itemErr, it.id, "名前が空の項目があります");
  // 縦持ちデータで同じになってしまう列（項目名と条件の値がすべて同じ）
  const sigs = new Set();
  for (const col of measures) {
    const sig = JSON.stringify([col.item.name.trim(), ...condCols.map((c) => col.cv[c.id]?.text.trim() ?? null)]);
    if (sigs.has(sig) && col.item.name.trim()) err(itemErr, col.item.id, `項目${name(col.item.name.trim())}: 項目名と条件がまったく同じ列があります（縦持ちで区別できません）`);
    sigs.add(sig);
  }
  // 表に出ていない入力済みのデータ（帯を外した・値を消した・測らない組み合わせにした列）
  const live = new Set([...st.attrs.map((a) => a.id), ...measures.map((c) => c.id)]);
  const hidden = dataCount(st, (k) => !live.has(k));
  if (hidden) msgs.push({ level: "w", purge: true,
    text: `表に出ていない入力済みのデータが ${hidden} セルあります（帯・値・測らない組み合わせを戻すと再び表示されます。保存ファイルには残ります）` });

  /* 行の識別（ID）：左側の行属性を「 | 」でつないだ文字列。何か入っている行では、左側の行属性は空白も NA も認めず、ID の重複も認めない。
   * 右側の行属性は空白を認める（備考など）が、NA は認めない。何も入っていない行（入力待ちの空の行）は無視する */
  const attrCellErr = new Map(); // "行の添字|行属性の id" → 理由
  const targets = [], byId = new Map();
  let blankId = 0, naAttr = 0;
  st.rows.forEach((r, ri) => {
    if (!hasData(r)) return;
    let ok = leftAttrs.length > 0;
    for (const a of leftAttrs) {
      const v = r[a.id];
      if (isEmpty(v)) { attrCellErr.set(ri + "|" + a.id, "ID（左側の行属性）が空です。フォームではこの行を選べません"); ok = false; blankId++; }
      else if (isNA(v)) { attrCellErr.set(ri + "|" + a.id, "行属性に NA（欠測）は使えません"); ok = false; naAttr++; }
    }
    for (const a of rightAttrs) if (isNA(r[a.id])) { attrCellErr.set(ri + "|" + a.id, "行属性に NA（欠測）は使えません"); naAttr++; }
    if (!ok) return;
    // id は表示と検索に使う文字列。同じかどうかは行属性ごとの値の組（key）で決める（値に「 | 」が入っていても取り違えない）
    const parts = leftAttrs.map((a) => r[a.id]), id = parts.join(" | "), key = JSON.stringify(parts);
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push({ ri, id, key, parts });
  });
  let dupRows = 0;
  for (const list of byId.values()) {
    if (list.length === 1) { targets.push(list[0]); continue; }
    dupRows += list.length;
    const nos = list.map((t) => t.ri + 1).join("・");
    for (const t of list) for (const a of leftAttrs) attrCellErr.set(t.ri + "|" + a.id, `同じ ID の行があります（${nos} 行目）。フォームではこの行を選べません`);
  }
  targets.sort((a, b) => a.ri - b.ri);
  if (blankId) msgs.push({ level: "e", text: `ID（左側の行属性）が空のセルが ${blankId} 個あります（値の入った行では、左側の行属性は空にできません）` });
  if (dupRows) msgs.push({ level: "e", text: `ID（左側の行属性の組み合わせ）が同じ行が ${dupRows} 行あります` });
  if (naAttr) msgs.push({ level: "e", text: `行属性に NA（欠測）が ${naAttr} セルあります（行属性には欠測を使えません）` });
  if (!leftAttrs.length && st.rows.some(hasData))
    warn("左側に行属性がないため、行を見分けられません（フォームで入力するには、左側に行属性を1つ以上置いてください）");
  const started = st.rows.filter(hasData).length;
  // 外部の DB との連携：1つの DB と連携できる条件は1つまで（ID の列が1つしかないため）。ID のない名前・DB に見つからない ID
  for (const d of ctx.condDbs) {
    const cs = st.conds.filter((c) => c.db === d.id);
    if (cs.length > 1) for (const c of cs) err(condErr, c.id, `外部の DB「${d.label}」と連携できる条件は1つまでです（${cs.map((x) => name(cname(x))).join("・")}）`);
  }
  const miss = ctx.missingNames;
  if (miss) warn(`外部の DB の ID がない名前が ${miss} 件あります（ID がないとアップロードできません。DB の名前から選び直すか、DB の管理者に ID を付けてもらいます）`);
  const gone = ctx.goneIds;
  if (gone.length) warn(`外部の DB に見つからない ID があります：${gone.map((x) => `${x.o[x.key]}（${x.o.ref}）`).join("・")}`);

  const uniq = [...new Map(msgs.map((m) => [m.text, m])).values()];
  return {
    all, measures, leftAttrs, rightAttrs, condCols, levels: levels(st), hidden,
    columns: [...leftAttrs, ...measures, ...rightAttrs], // 表の列の並び（data-c はこの添字）
    attrIds: new Set(st.attrs.map((a) => a.id)),
    nodeErr, itemErr, condErr, msgs: uniq, errors: uniq.filter((m) => m.level === "e"),
    attrCellErr, targets, targetRows: new Set(targets.map((t) => t.ri)), invalidRows: started - targets.length,
    colMap: new Map([...st.attrs, ...measures].map((c) => [c.id, c])),
  };
}
