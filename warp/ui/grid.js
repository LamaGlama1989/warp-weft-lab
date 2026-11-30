/*
 * Warp Lab の画面：表（多重ヘッダ）の描画と、データセルの入力・範囲選択・コピーと貼り付け、選んだセルが縦持ちデータでどう記録されるかの表示。
 */
import { ITEM_COL, NA, UNIT_COL, VALUE_COL, disp, iname, isEmpty, isNA, itemLabel } from "../../shared/long.js";
import { $, el, esc, toast } from "../../shared/ui/dom.js";
import { TYPES, cellIssue, clean, colType, fixMsg, isAttrCol, isDateType, normalizeValue, parseTsv, toHalfNum, toTsv } from "../model/values.js";
import { attrLoc, cname, valueAt } from "../model/table.js";
import { model, pushHistory, setModel, state, ui } from "./core.js";
import { focusNode, focusTarget, structural } from "./side.js";
import { bandOps, setSel } from "./bands.js";
import { closeChoice, menu, openChoice, pickChoice, setMenuOn } from "./typepop.js";
import { dbTag } from "./dblink.js";
import { buildModel, cellsChanged, refresh, renderMessages } from "./render.js";

/* ---------- 表の描画 ---------- */
// keepBody: 名前の入力中など、列と行の形が変わらなければ見出しだけを作り直す（セルの入力欄は作り直さない）
export let gridShape = null; // 今の入力欄を作ったときの形（行数・列の id と入力の種類）
export function renderGrid({ keepBody = false } = {}) {
  closeChoice();
  const wrap = $("gridWrap");
  wrap.querySelector(".empty")?.remove();
  updateGridStatus();
  const nx = model.all.length - model.measures.length;
  $("btnRestore").hidden = !nx;
  $("btnRestore").textContent = `測らない組み合わせ ${nx} 件を戻す`;
  if (!model.columns.length) {
    $("grid").replaceChildren();
    gridShape = null;
    wrap.appendChild(el("div", "empty", "左の「測った値」で項目を追加すると、ここに表ができます。"));
    return;
  }
  const shape = [state.rows.length, model.leftAttrs.length, ...model.columns.map((c) => c.id + ":" + colType(c))].join("|");
  if (keepBody && shape === gridShape && $("grid").tHead) $("grid").tHead.replaceWith(gridHead());
  else { $("grid").replaceChildren(gridHead(), gridBody()); gridShape = shape; }
  stickLeftCols();
  paintSel();
  highlightHeader();
}
/* 列ヘッダ。各列の段ごとの値を並べ、同じ値が横に続けば横に結合する。
 * 値のない段は、その下の見出しを上に伸ばして埋める（例: 時刻の掛からない体重は「体重」を時刻の段まで伸ばす）。下に見出しがない末尾の段だけ、上の見出しを下に伸ばす。
 * 下へ伸ばすのは、横に結合したすべての列で同じ見出しが続く間だけ（左端の列だけで決めると、ほかの列の段を消してしまう）。
 * 新しい見出しが1つも始まらない段（上下の見出しが伸びて埋まっただけの段）は表示しない。行属性は全段を縦に結合して左端・右端に置く */
export function gridHead() {
  const { measures: cols, levels: ls, leftAttrs, rightAttrs, nodeErr, itemErr, condErr } = model;
  const H = ls.length, NC = cols.length;
  const cells = [];
  if (H && NC) {
    const tup = cols.map((c) => ls.map((lv) => valueAt(c, lv)));
    const owner = tup.map((t) => t.map((v, l) => {
      if (v) return l;
      const below = t.findIndex((x, k) => k > l && x);
      if (below >= 0) return below;
      for (let k = l - 1; k >= 0; k--) if (t[k]) return k;
      return l;
    }));
    const ident = (c, l) => { const o = owner[c][l]; return o + "|" + tup[c].slice(0, o + 1).map((v) => (v ? v.k : "-")).join("/"); };
    const done = Array.from({ length: H }, () => new Array(NC).fill(false));
    for (let l = 0; l < H; l++) for (let c = 0; c < NC; c++) {
      if (done[l][c]) continue;
      const id = ident(c, l);
      let cs = 1; while (c + cs < NC && ident(c + cs, l) === id) cs++;
      let rs = 1; while (l + rs < H && Array.from({ length: cs }, (_, j) => ident(c + j, l + rs)).every((x) => x === id)) rs++;
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) done[l + i][c + j] = true;
      const o = owner[c][l], lv = ls[o], v = tup[c][o], leaf = l + rs === H && cs === 1;
      const th = el("th", (lv.t === "cname" ? "k-group" : lv.t === "item" ? "k-item" : "k-value") + (cs > 1 ? " span" : "") + (l + rs === H ? " hb" : "") + (leaf ? " leaf" : ""));
      th.appendChild(el("span", "lbl", v.label || "（空）"));
      const tag = dbTag(lv, v, cols[c]);
      if (tag) th.appendChild(tag);
      let e = null;
      if (lv.c) { th.dataset.c = lv.c.id; if (lv.t === "cond") th.dataset.v = v.k; e = condErr.get(lv.c.id); }
      else { th.dataset.i = cols[c].item.id; e = itemErr.get(cols[c].item.id); }
      if (e) th.classList.add("error");
      th.title = e || "クリックで左の該当箇所へ";
      if (leaf) {
        const x = el("button", "x", "×");
        x.dataset.exclude = cols[c].id; x.tabIndex = -1;
        x.title = "この組み合わせは測らない（表から外す。ツールバーのボタンで戻せます）";
        th.appendChild(x);
      }
      th.colSpan = cs;
      cells.push({ l, rs, th });
    }
  }
  const keep = H && NC ? [...Array(H).keys()].filter((l) => cells.some((x) => x.l === l)) : [0];
  const depth = keep.length;
  // hb: 見出しの下端に接するセル（ヘッダ下の細線を引く）
  const attrTh = (a) => {
    const c = el("th", "k-attr hb" + (nodeErr.has(a.id) ? " error" : ""));
    c.dataset.id = a.id;
    c.appendChild(el("span", "lbl", a.label || "（空）"));
    c.title = nodeErr.get(a.id) || "クリックで左の行属性の該当箇所へ";
    c.rowSpan = depth;
    return c;
  };
  const thead = el("thead");
  keep.forEach((l, i) => {
    const tr = el("tr");
    if (i === 0) {
      const corner = el("th", "rownum-h"); corner.rowSpan = depth; stickAt(corner, 0); tr.appendChild(corner);
      leftAttrs.forEach((a, k) => { const c = attrTh(a); stickAt(c, k + 1); tr.appendChild(c); });
    }
    for (const x of cells.filter((x) => x.l === l)) { x.th.rowSpan = keep.filter((k) => k >= x.l && k < x.l + x.rs).length; tr.appendChild(x.th); }
    if (i === 0) rightAttrs.forEach((a) => tr.appendChild(attrTh(a)));
    thead.appendChild(tr);
  });
  return thead;
}
// セルのツールチップ：その値が縦持ちデータでどう記録されるか
export function colTip(col) {
  if (isAttrCol(col)) return `行属性: ${col.label}`;
  return [`項目: ${itemLabel(col.item)}`, ...model.condCols.filter((c) => col.cv[c.id]).map((c) => `${cname(c)}: ${col.cv[c.id].text.trim()}`)].join("\n");
}
// 日付・日時の列は、正しい形の値（か空）なら日付の入力欄にする。合わない値は文字のまま見せて直してもらう
export function fitInputType(inp, col) {
  const t = colType(col);
  const want = isDateType(t) && inp.value !== "NA" && !cellIssue(col, inp.value) ? (t === "date" ? "date" : "datetime-local") : "text";
  if (inp.type === want) return;
  const v = inp.value;
  inp.type = want;
  inp.value = v;
}
export function gridBody() {
  const { columns, attrIds, leftAttrs } = model;
  const tbody = el("tbody");
  state.rows.forEach((row, ri) => {
    const tr = el("tr");
    const rh = el("th", "rownum", String(ri + 1));
    stickAt(rh, 0);
    rh.title = "番号の上で × を押すと削除 ／ 行の境目の ＋ で挿入 ／ セルで Alt+↑↓ を押すと行を移動";
    const del = el("button", "del", "×");
    del.title = "この行を削除"; del.dataset.delrow = ri;
    const ins = el("button", "ins");
    ins.title = "ここに行を挿入"; ins.dataset.insrow = ri; ins.tabIndex = -1;
    rh.append(del, ins);
    if (ri === state.rows.length - 1) {
      const end = el("button", "ins end");
      end.title = "最後に行を追加"; end.dataset.insrow = ri + 1; end.tabIndex = -1;
      rh.appendChild(end);
    }
    tr.appendChild(rh);
    columns.forEach((col, ci) => {
      const isAttr = attrIds.has(col.id), type = colType(col);
      const td = el("td", (isAttr ? "attr " : "") + "t-" + type);
      if (ci < leftAttrs.length) { stickAt(td, ci + 1); if (ci === leftAttrs.length - 1) td.classList.add("stick-end"); }
      const inp = el("input");
      inp.value = disp(row[col.id]);
      fitInputType(inp, col);
      inp.dataset.r = ri; inp.dataset.c = ci;
      inp.autocomplete = "off";
      if (type === "number") inp.inputMode = "decimal";
      td.appendChild(inp);
      markCell(inp);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  return tbody;
}
// 固定する列（行番号と左端の行属性）の k 番目のセル。left は表に置く変数 --sk{k} で決める（セルごとに書き直さない）
export function stickAt(cell, k) { cell.dataset.stick = k; cell.style.left = `var(--sk${k}, 0px)`; }
// --sk{k} を、左隣までの列幅の合計にする。
// 行属性の列幅は入力内容で変わるので、1行目のセルの大きさを見張って付け直す
export let stickyObserver = null;
export function stickLeftCols() {
  stickyObserver?.disconnect();
  const t = $("grid");
  const first = t.tBodies[0]?.rows[0];
  if (!first) return;
  const lead = [...first.cells].slice(0, model.leftAttrs.length + 1);
  const apply = () => {
    const ws = lead.map((cell) => cell.offsetWidth), tw = t.offsetWidth; // 先に幅を読んでから書く（読み書きを交互にすると遅い）
    t.style.setProperty("--table-w", tw + "px");
    let x = 0;
    ws.forEach((w, k) => { t.style.setProperty(`--sk${k}`, x + "px"); x += w; });
  };
  apply();
  stickyObserver = new ResizeObserver(apply);
  lead.forEach((c) => stickyObserver.observe(c));
}
// 入力の種類に合わない値なら、セルに印を付けてツールチップに理由を出す
// 行属性の決まり（ID が空・重複・NA）と、入力の種類に合わない値
export const issueAt = (ri, col) => model.attrCellErr.get(ri + "|" + col.id) || cellIssue(col, state.rows[ri]?.[col.id]);
export function markCell(inp) {
  const ri = +inp.dataset.r, col = model.columns[+inp.dataset.c], v = state.rows[ri]?.[col.id];
  const issue = issueAt(ri, col), td = inp.parentElement;
  td.classList.toggle("bad", !!issue);
  td.classList.toggle("miss", isAttrCol(col) && !!model.attrCellErr.get(ri + "|" + col.id) && isEmpty(v));
  td.classList.toggle("na", isNA(v));
  // 未入力：ID のそろった行の、まだ何も入っていない値のセル（欠測とは別に注意を促す）
  td.classList.toggle("todo", !isAttrCol(col) && isEmpty(v) && model.targetRows.has(ri));
}
// セルのツールチップは、マウスを乗せたときに作る（名前を変えても、セルごとに書き直さなくてよい）
export function cellTip(inp) {
  const ri = +inp.dataset.r, col = model.columns[+inp.dataset.c], v = state.rows[ri]?.[col.id], issue = issueAt(ri, col);
  return colTip(col) + `\n入力: ${TYPES[colType(col)].name}` + (isNA(v) ? "\n欠測（NA）" : "") + (issue ? `\n⚠ ${issue}` : "");
}
export function setupGrid() {
  $("grid").addEventListener("mouseover", (e) => { const inp = e.target.closest?.("tbody input"); if (inp) inp.title = cellTip(inp); });
}
export const markAllCells = () => $("grid").querySelectorAll("tbody input").forEach(markCell);
// 確認が必要なセルの位置（上の行から順）
export function badCells() {
  const out = [];
  state.rows.forEach((r, ri) => model.columns.forEach((c, ci) => { if (issueAt(ri, c)) out.push([ri, ci]); }));
  return out;
}
export function updateGridStatus() {
  const { columns } = model;
  const bad = badCells().length;
  $("btnBad").hidden = !bad;
  $("btnBad").textContent = `⚠ 確認が必要なセル ${bad} 件`;
  const filled = state.rows.reduce((s, r) => s + columns.filter((c) => !isEmpty(r[c.id]) && !isNA(r[c.id])).length, 0);
  const nas = state.rows.reduce((s, r) => s + columns.filter((c) => isNA(r[c.id])).length, 0);
  const todo = model.targets.reduce((s, t) => s + model.measures.filter((c) => isEmpty(state.rows[t.ri][c.id])).length, 0);
  const b = selBox();
  const selText = b && (b.r1 > b.r0 || b.c1 > b.c0) ? `${b.r1 - b.r0 + 1} × ${b.c1 - b.c0 + 1} セルを選択中 ・ ` : "";
  $("gridStatus").textContent = columns.length ? `${selText}${state.rows.length} 行 × ${columns.length} 列（入力済み ${filled}・NA ${nas}・未入力 ${todo}）` : "";
}
// サイドバーで編集中の行属性・項目・条件の見出しを光らせる
export function highlightHeader() {
  $("grid").querySelectorAll("thead th.hl").forEach((th) => th.classList.remove("hl"));
  const a = document.activeElement, k = a?.closest?.("#itemSec, #bandSec") ? a.dataset.k : null;
  let q = null;
  if (k) {
    const [kind, id, vid] = k.split(":"), e = CSS.escape;
    q = kind === "in" || kind === "iu" ? `th[data-i="${e(id)}"]` : kind === "cn" ? `th[data-c="${e(id)}"]` : kind === "cv" ? `th[data-v="${e(vid)}"]` : null;
  } else if (ui.focusedId && attrLoc(state, ui.focusedId)) q = `th[data-id="${CSS.escape(ui.focusedId)}"]`;
  if (q) $("grid").querySelectorAll("thead " + q).forEach((th) => th.classList.add("hl"));
}
/* ---------- 選んだセルが縦持ちデータでどう記録されるか ---------- */
export function renderRecbar() {
  const [r, c] = ui.lastCell || [], col = model.columns[c], row = state.rows[r];
  const box = $("recbar");
  if (!col || !row) { box.innerHTML = `<span class="lead">表のセルを選ぶと、その値が縦持ちデータでどう記録されるかをここに出します。</span>`; return; }
  if (isAttrCol(col)) {
    box.innerHTML = `<span class="lead">行属性のセルです。この行の値がすべて、縦持ちデータで</span><span class="kv attr"><span>${esc(col.label || "（行属性）")}</span><span>${esc(disp(row[col.id])) || "&nbsp;"}</span></span><span class="lead">を持ちます。</span>`;
    return;
  }
  const attr = (a) => ({ k: a.label || "（行属性）", v: disp(row[a.id]), cls: "attr" });
  const kvs = [...model.leftAttrs.map(attr),
    ...model.condCols.filter((cd) => col.cv[cd.id]).map((cd) => ({ k: cname(cd), v: col.cv[cd.id].text.trim(), cls: "cc", h: cd.h })),
    { k: ITEM_COL, v: iname(col.item), cls: "item" }, { k: VALUE_COL, v: disp(row[col.id]), cls: "val" },
    ...(col.item.unit.trim() ? [{ k: UNIT_COL, v: col.item.unit.trim(), cls: "" }] : []), ...model.rightAttrs.map(attr)];
  box.innerHTML = `<span class="lead">このセルは縦持ちデータの1行になります：</span>` + kvs.map((x) =>
    `<span class="kv ${x.cls}"${x.h != null ? ` style="--h:${x.h}"` : ""}><span>${esc(x.k)}</span><span>${esc(x.v) || "&nbsp;"}</span></span>`).join("");
}
export let clickedFocused = false; // 押す前からそのセルにフォーカスがあったか
export function setupRecord() {
  $("grid").addEventListener("mousedown", (e) => { clickedFocused = !!e.target.closest("tbody input") && document.activeElement === e.target; }, true);
  $("grid").addEventListener("click", (e) => {
    const ci = e.target.closest("tbody td.t-choice input");
    if (ci) {
      if (e.shiftKey || isMultiSel()) return;
      if (clickedFocused || e.clientX > ci.getBoundingClientRect().right - 26) menu.inp === ci ? closeChoice() : openChoice(ci, null);
      return;
    }
    const del = e.target.closest("[data-delrow]");
    if (del) {
      pushHistory();
      ui.sel = null;
      state.rows.splice(+del.dataset.delrow, 1);
      if (!state.rows.length) state.rows.push({});
      refresh();
      return;
    }
    const ins = e.target.closest("[data-insrow]");
    if (ins) {
      const ri = +ins.dataset.insrow;
      pushHistory();
      ui.sel = null;
      state.rows.splice(ri, 0, {});
      refresh();
      inputAt(ri, 0)?.focus();
      return;
    }
    const x = e.target.closest("[data-exclude]");
    if (x) { bandOps.exclude(x.dataset.exclude); return; }
    // 表のヘッダをクリック → サイドバーの該当箇所へ（条件は編集欄を開く）
    const th = e.target.closest("thead th");
    if (!th) return;
    if (th.dataset.id) { focusNode(th.dataset.id, true); return; }
    if (th.dataset.i) { focusTarget("in:" + th.dataset.i, true); return; }
    const cid = th.dataset.c;
    if (!cid) return;
    const k = th.dataset.v ? `cv:${cid}:${th.dataset.v}` : "cn:" + cid;
    if (ui.selCond === cid) focusTarget(k, true);
    else structural(() => setSel(cid), { history: false, focus: k, select: true });
  });
  $("btnRestore").addEventListener("click", () => bandOps.restore());
}
/* ---------- データセル ---------- */
export const inputAt = (r, c) => $("grid").querySelector(`tbody input[data-r="${r}"][data-c="${c}"]`);
// 値を入力の種類に合わせて直してから書く（空なら消す）。表とフォームで共通
export function setValue(ri, col, v) {
  v = normalizeValue(col, v);
  if (v === "") delete state.rows[ri][col.id]; else state.rows[ri][col.id] = v;
}
export const setCell = (ri, ci, v) => setValue(ri, model.columns[ci], v); // 表のセル（列は表の並びの添字）
// セルの値を変えたあとの更新。行属性を変えた・空の行に書き始めたときは、ID の決まり（空・重複）を見直す
export function cellEdited(inp) {
  const ri = +inp.dataset.r, col = model.columns[+inp.dataset.c];
  if (isAttrCol(col) || !model.targetRows.has(ri)) { setModel(buildModel()); markAllCells(); renderMessages(); }
  else markCell(inp);
  cellsChanged();
}
// 隣のセルへ移る（一番下より下へ行くときは行を足す）。移れたら true
export function move(inp, dr, dc) {
  const r = +inp.dataset.r + dr, c = +inp.dataset.c + dc;
  if (dr > 0 && r >= state.rows.length) { state.rows.push({}); refresh(); }
  const next = inputAt(r, c);
  if (next) { next.focus(); next.select(); return true; }
  return false;
}
/* 範囲選択: ui.sel = { ar, ac（起点。入力欄のフォーカスはここに残す）, fr, fc（終点） }。
 * Shift+矢印・ドラッグ・Shift+クリックで広げ、Delete/Backspace で中身を消し、Ctrl+C/X でタブ区切りとしてコピーする */
export const cellPos = (inp) => [+inp.dataset.r, +inp.dataset.c];
export function selBox() {
  const s = ui.sel;
  if (!s) return null;
  return { r0: Math.min(s.ar, s.fr), r1: Math.max(s.ar, s.fr), c0: Math.min(s.ac, s.fc), c1: Math.max(s.ac, s.fc) };
}
export const isMultiSel = () => { const b = selBox(); return !!b && (b.r1 > b.r0 || b.c1 > b.c0); };
export function paintSel() {
  $("grid").querySelectorAll("td.sel").forEach((td) => td.classList.remove("sel"));
  const b = selBox();
  if (b && isMultiSel()) {
    for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) inputAt(r, c)?.parentElement.classList.add("sel");
  }
  updateGridStatus();
}
export function setSelRange(sel) { ui.sel = sel; paintSel(); }
// 終点を (fr, fc) に動かす（表の範囲に収める）
export function extendSel(fr, fc) {
  const s = ui.sel;
  if (!s) return;
  fr = Math.max(0, Math.min(state.rows.length - 1, fr));
  fc = Math.max(0, Math.min(model.columns.length - 1, fc));
  setSelRange({ ...s, fr, fc });
  inputAt(fr, fc)?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
export function selTsv() {
  const b = selBox(), lines = [];
  for (let r = b.r0; r <= b.r1; r++) {
    const cols = [];
    for (let c = b.c0; c <= b.c1; c++) cols.push(disp(state.rows[r][model.columns[c].id]));
    lines.push(cols);
  }
  return toTsv(lines);
}
export function clearSelCells() {
  const b = selBox();
  pushHistory();
  for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) {
    setCell(r, c, "");
    const inp = inputAt(r, c);
    if (inp) { inp.value = ""; markCell(inp); }
  }
  cellsChanged();
}
export function setupCells() {
  $("grid").addEventListener("focusin", (e) => {
    if (!e.target.matches("tbody input")) return;
    ui.cellDirty = false;
    e.target.select();
    const [r, c] = cellPos(e.target);
    ui.lastCell = [r, c];
    renderRecbar();
    if (!ui.sel || ui.sel.ar !== r || ui.sel.ac !== c) setSelRange({ ar: r, ac: c, fr: r, fc: c });
  });
  // 表の外を押したら範囲選択をやめる
  document.addEventListener("mousedown", (e) => { if (ui.sel && !e.target.closest?.("#grid tbody")) setSelRange(null); });
  $("grid").addEventListener("mousedown", (e) => {
    const inp = e.target.closest("tbody input");
    if (!inp || e.button !== 0) return;
    const [r, c] = cellPos(inp);
    if (e.shiftKey && ui.sel) { e.preventDefault(); extendSel(r, c); return; } // 起点のフォーカスを保ったまま広げる
    dragSel = true;
    if (ui.sel && (ui.sel.ar !== r || ui.sel.ac !== c)) setSelRange(null); // 別のセルを押したら選び直し（focusin で起点になる）
  });
  $("grid").addEventListener("mouseover", (e) => {
    if (!dragSel || !ui.sel) return;
    const inp = e.target.closest("tbody input");
    if (!inp) return;
    const [r, c] = cellPos(inp);
    if (r === ui.sel.fr && c === ui.sel.fc) return;
    extendSel(r, c);
    const a = inputAt(ui.sel.ar, ui.sel.ac);
    if (a && isMultiSel()) try { a.setSelectionRange(0, 0); } catch {} // 起点の文字がドラッグで選ばれたままにならないように（日付の欄では使えない）
  });
  document.addEventListener("mouseup", () => { dragSel = false; });
  $("grid").addEventListener("copy", (e) => {
    if (!isMultiSel()) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selTsv());
    toast("選んだセルをコピーしました");
  });
  $("grid").addEventListener("cut", (e) => {
    if (!isMultiSel()) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", selTsv());
    clearSelCells();
  });
  $("grid").addEventListener("input", (e) => {
    const inp = e.target;
    if (!inp.matches("tbody input")) return;
    const type = colType(model.columns[+inp.dataset.c]);
    if (type === "number" && !e.isComposing) halfWidthCell(inp);
    if (!ui.cellDirty) { pushHistory(); ui.cellDirty = true; }
    setCell(+inp.dataset.r, +inp.dataset.c, inp.value);
    cellEdited(inp);
    if (type === "choice") openChoice(inp, inp.value);
  });
  $("grid").addEventListener("compositionend", (e) => {
    const inp = e.target;
    if (!inp.matches("tbody input") || colType(model.columns[+inp.dataset.c]) !== "number" || !halfWidthCell(inp)) return;
    setCell(+inp.dataset.r, +inp.dataset.c, inp.value);
    cellEdited(inp);
  });
  // 欄を離れたとき：前後の空白を取り除き、表記を整える。日付・日時の列で文字のまま入力した値が正しい形になったら、日付の入力欄に戻す
  $("grid").addEventListener("change", (e) => {
    const inp = e.target;
    if (!inp.matches("tbody input") || inp.type !== "text") return;
    const ri = +inp.dataset.r, ci = +inp.dataset.c, col = model.columns[ci], v = state.rows[ri]?.[col.id];
    if (typeof v === "string" && clean(v) !== v) {
      setCell(ri, ci, clean(v));
      cellEdited(inp);
      toast(fixMsg([v]));
    }
    inp.value = disp(state.rows[ri][col.id]);
    markCell(inp);
    if (isDateType(colType(col))) fitInputType(inp, col);
  });
  $("grid").addEventListener("focusout", (e) => { if (e.target === menu.inp) closeChoice(); });
  $("btnBad").addEventListener("click", () => {
    const cells = badCells();
    if (!cells.length) return;
    const [lr, lc] = ui.lastCell || [-1, -1];
    const [r, c] = cells.find(([r, c]) => r > lr || (r === lr && c > lc)) || cells[0];
    const inp = inputAt(r, c);
    inp?.focus();
    inp?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  $("grid").addEventListener("keydown", (e) => {
    const inp = e.target;
    if (!inp.matches("tbody input")) return;
    // 日付の入力欄では文字の位置が取れない（null）ので、左右の矢印は欄の中の移動に使う
    const atStart = inp.selectionStart === 0 && inp.selectionEnd === 0;
    const atEnd = inp.selectionStart != null && inp.selectionStart === inp.value.length;
    const allSel = inp.selectionStart === 0 && inp.selectionEnd === inp.value.length;
    const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    // 選択肢の候補一覧が開いているとき：↑↓ で候補を選び、Enter・Tab で決めてから通常どおり隣のセルへ
    if (menu.inp === inp && !e.isComposing) {
      if (arrow && arrow[0] && !e.altKey && !e.shiftKey) { e.preventDefault(); setMenuOn(menu.on < 0 && arrow[0] < 0 ? -1 : menu.on + arrow[0]); return; }
      if (e.key === "Escape") { e.preventDefault(); closeChoice(); return; }
      if (e.key === "Enter" || e.key === "Tab") { if (menu.on >= 0) pickChoice(menu.on); else closeChoice(); }
    }
    // Alt+↑↓：今の行を上下の行と入れ替える（サイドバーの並べ替えと同じキー）
    if (arrow && arrow[0] && e.altKey && !e.shiftKey && !e.ctrlKey) {
      e.preventDefault();
      const [r, c] = cellPos(inp), to = r + arrow[0];
      if (to < 0 || to >= state.rows.length) return;
      pushHistory();
      ui.sel = null;
      [state.rows[r], state.rows[to]] = [state.rows[to], state.rows[r]];
      refresh();
      inputAt(to, c)?.focus();
      return;
    }
    // Shift+矢印：セルの中身が全選択（入ってきた直後）か、すでに範囲選択中なら範囲を広げる。文字の途中なら文字の選択のまま
    if (arrow && e.shiftKey && !e.ctrlKey && !e.altKey && (allSel || isMultiSel())) {
      e.preventDefault();
      extendSel(ui.sel.fr + arrow[0], ui.sel.fc + arrow[1]);
      return;
    }
    if (isMultiSel()) {
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); clearSelCells(); return; }
      if (e.key === "Escape") { e.preventDefault(); setSelRange({ ...ui.sel, fr: ui.sel.ar, fc: ui.sel.ac }); return; }
      // 文字を打ち始めたら、起点のセルの入力に戻る
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) setSelRange({ ...ui.sel, fr: ui.sel.ar, fc: ui.sel.ac });
    }
    switch (e.key) {
      case "Enter": if (e.isComposing) break; e.preventDefault(); move(inp, e.shiftKey ? -1 : 1, 0); break;
      case "ArrowDown": e.preventDefault(); move(inp, 1, 0); break;
      case "ArrowUp": e.preventDefault(); move(inp, -1, 0); break;
      case "ArrowLeft": if (atStart || allSel) { e.preventDefault(); move(inp, 0, -1); } break;
      case "ArrowRight": if (atEnd || allSel) { e.preventDefault(); move(inp, 0, 1); } break;
      case "Tab": if (move(inp, 0, e.shiftKey ? -1 : 1)) e.preventDefault(); break;
    }
  });
  // Excel などからの複数セルの貼り付け（タブ区切り・改行区切り）
  $("grid").addEventListener("paste", (e) => {
    const inp = e.target;
    if (!inp.matches("tbody input")) return;
    const text = (e.clipboardData || window.clipboardData).getData("text");
    const rows = parseTsv(text), single = rows.length === 1 && rows[0].length === 1;
    const b = isMultiSel() ? selBox() : null;
    if (single && !b) {
      // 文字の欄は、ふつうに貼り付ける（カーソルの位置に入る）。"…" で囲んだ値はほどいてから入れる
      // 日付の入力欄は 2026/4/1 のような文字を受け付けないので、直してから入れる
      if (inp.type === "text" && rows[0][0] === text.replace(/\r?\n$/, "")) return;
      e.preventDefault();
      pushHistory();
      setCell(+inp.dataset.r, +inp.dataset.c, clean(rows[0][0]));
      refresh();
      inputAt(+inp.dataset.r, +inp.dataset.c)?.focus();
      return;
    }
    e.preventDefault();
    if (single) {
      pushHistory();
      const v = clean(rows[0][0]);
      for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) setCell(r, c, v);
      refresh();
      inputAt(ui.sel.ar, ui.sel.ac)?.focus();
      toast(`選んだ ${(b.r1 - b.r0 + 1) * (b.c1 - b.c0 + 1)} セルに貼り付けました`);
      return;
    }
    const r0 =b ? b.r0 : +inp.dataset.r, c0 = b ? b.c0 : +inp.dataset.c;
    let n = 0, clipped = false;
    pushHistory();
    while (state.rows.length < r0 + rows.length) state.rows.push({});
    rows.forEach((cols, dr) => cols.forEach((v, dc) => {
      if (c0 + dc >= model.columns.length) { clipped = true; return; }
      setCell(r0 + dr, c0 + dc, clean(v)); n++;
    }));
    refresh();
    inputAt(r0, c0)?.focus();
    toast(`${n} セルを貼り付けました` + (clipped ? "（右端を超えた分は無視）" : ""));
  });
}
export let dragSel = false;
// 数値の列の全角を半角に直す（IME の変換中は直さず、確定してから直す）
export function halfWidthCell(inp) {
  const v = toHalfNum(inp.value);
  if (v === inp.value) return false;
  const a = inp.selectionStart, b = inp.selectionEnd;
  inp.value = v;
  inp.setSelectionRange(a, b);
  return true;
}
