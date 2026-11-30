/*
 * 集計（縦持ちデータの記述統計）。Warp Lab と Weft Lab で共通の部品。見た目は stats.css。
 * 縦持ちデータ（1つの値が1行）を、まとめる列（分類の列。項目は常に）の値が同じ行どうしのグループに分け、グループごとに要約する。
 * 処理の流れ：縦持ちデータ → 絞り込み → グループ分け → 要約。結果は「横に並べる（既定）・縦に並べる・図にする」で見せる
 * （アプリの画面の切り替えの「グラフ」と区別して「図」と呼ぶ）。
 * 結果の値（行・平均の線）を押すと、要約の1行と、計算に使った元の縦持ちの行を開く。
 * NA と未入力は計算から外し、数だけを数える。型に合わない値も外す。数値でない項目は、値ごとの件数（度数）だけを出す。
 *
 * 使い方：createStats(host) で画面に結び付ける。host が渡すもの
 *   getLong()  ：縦持ちデータ { columns: [{ name, role? }], rows }（Warp Lab の longData・アップロード形式・Weft Lab のつないだ表）
 *   sx         ：集計の設定（newStatSettings の形）。この部品が書き換える。保存は host の仕事（onChange で知らせる）
 *   els        ：描く場所 { side, group, groupCount, stats, graphSec, graph, filter, view }
 *   onChange() ：設定が変わったとき（保存する）
 *   fileBase() ：CSV のファイル名のもと。download(name, content, type)・toast(msg) も host から
 *   emptyText  ：{ noItems, noValues } 項目がないとき・値がないときの案内（HTML）
 */
import { esc } from "./ui/dom.js";
import { NA, isNA, isEmpty, isNumeric, disp, iname, itemLabel, LONG_FIXED, toCsv, toTsv,
         ROWNO, ITEM_COL, VALUE_COL, UNIT_COL, DATASET_COL } from "./long.js";

export const STAT_DEFS = [["n", "n"], ["mean", "平均"], ["sd", "SD"], ["msd", "平均 ± SD"], ["se", "SE"], ["median", "中央値"], ["min", "最小"], ["max", "最大"], ["na", "NA の数"], ["todo", "未入力の数"]];
export const STAT_HEAD = { n: "n", mean: "平均", sd: "SD", msd: "平均 ± SD", se: "SE", median: "中央値", min: "最小", max: "最大", na: "NA", todo: "未入力" };
const SERIES = ["hsl(226 70% 55%)", "hsl(230 6% 56%)", "hsl(24 85% 50%)", "hsl(152 55% 38%)", "hsl(300 40% 50%)", "hsl(190 70% 40%)"];
const HUES = [24, 330, 262, 192, 145, 45, 0, 222]; // 条件の色相（Warp Lab の条件の色と同じ並び）
const STAT_PREVIEW_MAX = 500;  // 処理の途中のデータを表示する行数の上限

// 集計の設定（画面の状態。Warp Lab はブラウザに、Weft Lab は Weft ファイルに残す）
export const newStatSettings = () => ({ view: "wide", group: null, stats: ["n", "mean", "sd"], filters: [], sel: null, step: 3, gx: null, gc: null, center: "mean", err: "sd" });
// 保存した設定を読む（知らないもの・形の違うものは捨てる）
export function readStatSettings(ps, sx = newStatSettings()) {
  if (!ps || typeof ps !== "object") return sx;
  if (["wide", "long", "graph"].includes(ps.view)) sx.view = ps.view;
  if (Array.isArray(ps.group)) sx.group = ps.group.map(String);
  if (Array.isArray(ps.stats)) sx.stats = ps.stats.filter((k) => STAT_DEFS.some(([x]) => x === k));
  if (Array.isArray(ps.filters)) sx.filters = ps.filters.filter((f) => f && typeof f.key === "string").map((f) => ({ key: f.key, val: f.val == null ? null : String(f.val) }));
  if (typeof ps.gx === "string") sx.gx = ps.gx;
  if (typeof ps.gc === "string") sx.gc = ps.gc;
  if (["mean", "median"].includes(ps.center)) sx.center = ps.center;
  if (["sd", "se", "none"].includes(ps.err)) sx.err = ps.err;
  return sx;
}
// 保存する設定（選んでいる結果・処理の段階は残さない）
export const statSettingsToSave = (sx) => ({ view: sx.view, group: sx.group, stats: sx.stats, filters: sx.filters, gx: sx.gx, gc: sx.gc, center: sx.center, err: sx.err });

/* 縦持ちデータ → 集計の材料。決まった名前の列（行番号・項目・値・単位・型）以外は、すべて「分類の列」として扱い、
 * 多重ヘッダの構造（行属性か条件か）は見ない。分類の列の種類は、データから決める：
 *   同じ行の中で値が変わらない列 → 行属性（個体ID・処理区・備考など）。横に並べる表では行に置く
 *   同じ行の中で値が変わる列 → 条件（温度・反復など）。横に並べる表では列の見出しに置く
 * 「同じ行」は行番号で決める。「データセット」の列がある（Weft Lab でつないだ）ときは、データセット＋行番号で決める。
 * 値の並び（グループの順・見出しの順）は、縦持ちデータに最初に出てきた順。項目は「項目と単位」の組で1つ */
export function statSource(ld) {
  const roleOf = (c) => (c.role === "key" ? "key" : LONG_FIXED[c.name] || "class"); // 外部の DB の ID の列（Warp Lab の縦持ち）は集計に使わない
  const at = (role) => ld.columns.findIndex((c) => roleOf(c) === role);
  const iR = at("row"), iI = at("item"), iV = at("value"), iU = at("unit"), iT = at("type");
  const iD = ld.columns.findIndex((c) => c.name === DATASET_COL);
  const cls = ld.columns.map((c, i) => i).filter((i) => roleOf(ld.columns[i]) === "class");
  const items = new Map();
  const all = ld.rows.map((r) => {
    const name = String(r[iI] ?? ""), unit = iU < 0 ? "" : String(r[iU] ?? ""), key = name + "\u0001" + unit;
    let item = items.get(key);
    if (!item) items.set(key, item = { id: key, name, unit, type: iT < 0 ? "" : String(r[iT] ?? ""), order: items.size });
    const vals = {};
    for (const i of cls) vals[ld.columns[i].name] = r[i] == null ? "" : disp(r[i]);
    // 値の NA は、Warp Lab の画面の中では NA の印、アップロード形式・つないだ表では null（どちらも読めるように）
    // ri：行番号 − 1（表示用）。rk：行を区別する鍵（データセット＋行番号）
    return { ri: Number(r[iR]) - 1, rk: (iD < 0 ? "" : String(r[iD]) + "\u0001") + r[iR], item, v: r[iV] === null ? NA : r[iV] ?? "", vals };
  });
  let nCond = 0;
  const cols = cls.map((i) => {
    const name = ld.columns[i].name, per = new Map();
    let varies = false;
    for (const r of all) {
      const v = r.vals[name];
      if (!per.has(r.rk)) per.set(r.rk, v); else if (per.get(r.rk) !== v) { varies = true; break; }
    }
    const order = [...new Set(all.map((r) => r.vals[name]).filter((v) => !isEmpty(v)))];
    return { key: name, name: name || "（名前なし）", kind: varies ? "cond" : "attr", pos: i, order, h: varies ? HUES[nCond++ % HUES.length] : null };
  });
  return { cols, all, items: [...items.values()], itemPos: iI };
}
// 既定のまとめる列：どの行にも値があって、値が繰り返す行属性（処理区など。個体ID のように行ごとに違うものや、空欄のある備考は外す）と、すべての条件。
// 選んだ行属性でまとめると、どのグループも1行だけになる（区画の中の株の番号のように、値は繰り返しても、ほかの列と組むと1行ずつに分かれる）ときは、
// 右端の行属性から外していく。表の行属性はふつう左から右へ大きな単位から細かい単位（区画 → 処理 → 反復 → 株）に並ぶため。
// 「データセット」の列（Weft Lab がつなぐときに足す列）も既定では入れない（データセットをまたいで同じ処理などをまとめる）。
// 最初の手間を減らすための既定なので、外れた列は集計の画面で選び直せばよい（外したことは知らせない）
export function defaultGroup(src) {
  const rows = new Map();
  for (const r of src.all) if (!rows.has(r.rk)) rows.set(r.rk, r);
  const R = [...rows.values()];
  let rep = src.cols.filter((c) => c.kind === "attr" && c.key !== DATASET_COL && c.order.length < rows.size && R.every((r) => !isEmpty(r.vals[c.key])));
  const allSingle = (cs) => new Set(R.map((r) => JSON.stringify(cs.map((c) => r.vals[c.key])))).size === R.length;
  while (rep.length && R.length > 1 && allSingle(rep)) rep = rep.slice(0, -1);
  return [...rep, ...src.cols.filter((c) => c.kind === "cond")].map((c) => c.key);
}
const decimals = (v) => { const m = /\.(\d+)/.exec(String(v).replace(/e.*$/i, "")); return m ? m[1].length : 0; };
export function summarize(g) {
  g.num = g.item.type === "数値"; // 縦持ちデータの「型」の列で決める
  g.na = g.recs.filter((r) => isNA(r.v)).length;
  g.todo = g.recs.filter((r) => isEmpty(r.v)).length;
  const ok = g.recs.filter((r) => !isEmpty(r.v) && !isNA(r.v));
  if (!g.num) {
    g.n = ok.length; g.bad = 0;
    const cnt = new Map();
    for (const r of ok) cnt.set(r.v, (cnt.get(r.v) || 0) + 1);
    g.freq = [...cnt].sort((a, b) => b[1] - a[1]); // 件数の多い順（同じ件数なら、出てきた順）
    return;
  }
  const good = ok.filter((r) => isNumeric(r.v));
  g.bad = ok.length - good.length;
  g.good = new Set(good);
  const xs = good.map((r) => +r.v).sort((a, b) => a - b), n = xs.length;
  g.n = n;
  g.mean = n ? xs.reduce((s, x) => s + x, 0) / n : NaN;
  g.sd = n > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - g.mean) ** 2, 0) / (n - 1)) : NaN;
  g.se = g.sd / Math.sqrt(n);
  g.median = n ? (n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2) : NaN;
  g.min = n ? xs[0] : NaN; g.max = n ? xs[n - 1] : NaN;
  g.vd = Math.min(10, Math.max(0, ...good.map((r) => decimals(r.v)))); // 値の小数の桁（いちばん細かい値）
  g.dig = g.vd + 1; // 平均・SD・SE は、値の桁より1桁多く
}
// 中央値の桁：値と同じ桁。偶数個で真ん中2つの平均になり、桁が増えるときだけ1桁多く（例: 5 と 6 → 5.5）
const medDig = (g) => Number.isFinite(g.median) && +g.median.toFixed(g.vd) !== g.median ? g.vd + 1 : g.vd;
// 数値でない項目の度数（例: 対照 3・施肥 3）
export const freqText = (g) => g.freq.map(([v, n]) => `${v} ${n}`).join("・");
const fmt = (x, d) => Number.isFinite(x) ? x.toFixed(Math.max(0, d)) : "—";
export function statVal(g, k) {
  if (k === "n") return String(g.n);
  if (k === "na") return String(g.na);
  if (k === "todo") return String(g.todo);
  if (!g.num) return "—";
  if (k === "msd") return `${fmt(g.mean, g.dig)} ± ${fmt(g.sd, g.dig)}`;
  if (k === "mean" || k === "sd" || k === "se") return fmt(g[k], g.dig);
  if (k === "median") return fmt(g.median, medDig(g));
  return fmt(g[k], g.vd); // 最小・最大は値と同じ桁
}
// 縦持ちデータと設定から、グループと要約を作る
export function statModel(ld, sx) {
  const src = statSource(ld), cols = src.cols, keys = new Set(cols.map((c) => c.key));
  const group = (sx.group ?? defaultGroup(src)).filter((k) => keys.has(k));
  const gcols = cols.filter((c) => group.includes(c.key));
  const all = src.all;
  const filters = sx.filters.filter((f) => keys.has(f.key));
  const pass = (r) => filters.every((f) => f.val == null || r.vals[f.key] === f.val);
  const inAll = all.filter(pass);
  const recs = all.filter((r) => !isEmpty(r.v)), filtered = inAll.filter((r) => !isEmpty(r.v));
  const map = new Map(), groups = [];
  for (const r of inAll) {
    const key = [r.item.id, ...gcols.map((c) => r.vals[c.key])].join("\u0001");
    let g = map.get(key);
    if (!g) { g = { key, item: r.item, vals: Object.fromEntries(gcols.map((c) => [c.key, r.vals[c.key]])), recs: [] }; map.set(key, g); groups.push(g); }
    g.recs.push(r);
  }
  // 並び：項目の順 → まとめる列の値の順（どちらも縦持ちデータに出てきた順）
  const rank = (c, v) => { const i = c.order.indexOf(v); return i < 0 ? 1e9 : i; };
  const sortKey = (g) => [g.item.order, ...gcols.map((c) => rank(c, g.vals[c.key]))];
  groups.sort((a, b) => { const x = sortKey(a), y = sortKey(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; });
  groups.forEach(summarize);
  return { cols, gcols, all, recs, filtered, groups, filters, rank, items: src.items, itemPos: src.itemPos };
}

/* 画面に結び付ける。戻り値の render() で描き直す（集計の画面を出しているときに、host が呼ぶ） */
export function createStats(host) {
  const sx = host.sx, els = host.els, e = esc;
  let sm = null; // 直近の集計の結果
  const model = () => (sm = statModel(host.getLong(), sx));

  const chosenStats = () => STAT_DEFS.map(([k]) => k).filter((k) => sx.stats.includes(k));
  const unitOf = (it) => it.unit.trim();
  const gLabel = (g) => [...sm.gcols.map((c) => g.vals[c.key] || "—"), iname(g.item)].join("・");
  // 縦持ちの見出し（列の種類で色分け）
  const thOf = (c) => c.kind === "attr" ? `<th class="k-attr">${e(c.name)}</th>` : `<th class="cc" style="--h:${c.h}">${e(c.name)}</th>`;
  // 元データ（縦持ちの行）の表：見出しと1行。same はグループ分けに使った列（どの行も同じ値なので薄く出す）
  const recHead = () => `<th>${ROWNO}</th>` + sm.cols.map(thOf).join("") + `<th class="k-item">${ITEM_COL}</th><th class="st">${VALUE_COL}</th><th>${UNIT_COL}</th>`;
  const recCols = () => sm.cols.length + 4; // recHead の列の数
  function recCells(r, same) {
    const td = (k, v) => `<td class="${same?.has(k) ? "same" : ""}">${e(v)}</td>`;
    return `<td class="num">${r.ri + 1}</td>${sm.cols.map((c) => td(c.key, r.vals[c.key])).join("")}` +
      `<td${same ? ` class="same"` : ""}>${e(iname(r.item))}</td><td class="num${isNA(r.v) ? " na" : ""}">${isEmpty(r.v) ? "（未入力）" : e(disp(r.v))}</td><td>${e(unitOf(r.item))}</td>`;
  }
  const exNote = (g) => [g.na ? `NA ${g.na} レコード` : "", g.todo ? `未入力 ${g.todo} レコード` : "", g.bad ? `合わない値 ${g.bad} レコード` : ""].filter(Boolean).join("・");
  const anyFreq = () => sm.groups.some((g) => !g.num);
  function sumHead() {
    return sm.gcols.map(thOf).join("") + `<th class="k-item">${ITEM_COL}</th><th>${UNIT_COL}</th>` +
      chosenStats().map((k) => `<th class="st${k === "na" || k === "todo" ? " g" : ""}">${STAT_HEAD[k]}</th>`).join("") + (anyFreq() ? `<th>度数</th>` : "");
  }
  function sumCells(g, caret) {
    return sm.gcols.map((c, i) => `<td class="key">${i === 0 && caret != null ? `<span class="car">${caret}</span>` : ""}${e(g.vals[c.key] || "—")}</td>`).join("") +
      `<td class="key">${!sm.gcols.length && caret != null ? `<span class="car">${caret}</span>` : ""}${e(iname(g.item))}</td><td>${e(unitOf(g.item))}</td>` +
      chosenStats().map((k) => { const v = statVal(g, k), z = (k === "na" || k === "todo") && v === "0"; return `<td class="num${z ? " zero" : k === "todo" && g.todo ? " todo" : ""}">${v}</td>`; }).join("") +
      (anyFreq() ? `<td>${g.num ? "" : e(freqText(g))}</td>` : "");
  }
  // 詳細：要約の1行と、計算に使った元データ（縦持ちの行）。縦に並べるときは押した行が要約なので、元データだけ
  function detailHtml(g, withSummary) {
    const same = new Set(sm.gcols.map((c) => c.key));
    const rows = g.recs.map((r) => {
      const out = isEmpty(r.v) || isNA(r.v) || (g.num && !g.good.has(r));
      return `<tr class="${out ? "out" : ""}">${recCells(r, same)}</tr>`;
    }).join("");
    const sum = withSummary ? `<div class="st-dh"><b>要約</b></div><div class="st-tw"><table class="st-t"><thead><tr>${sumHead()}</tr></thead><tbody><tr class="sel">${sumCells(g)}</tr></tbody></table></div>` : "";
    const ex = exNote(g);
    return `<div class="st-detail"><button class="link" data-stclose title="閉じる">閉じる ×</button>${sum}` +
      `<div class="st-dh"><b>元データ ${g.recs.length} レコード</b>${ex ? `<span>${ex}は計算から除外</span>` : ""}</div>` +
      `<div class="st-tw"><table class="st-t"><thead><tr>${recHead()}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
  // 縦に並べる：1グループ1行
  function longResultHtml() {
    const n = sumHead().split("<th").length - 1;
    const body = sm.groups.map((g, i) => `<tr data-g="${i}" class="${g.key === sx.sel ? "sel" : ""}">${sumCells(g, g.key === sx.sel ? "▾" : "▸")}</tr>` +
      (g.key === sx.sel ? `<tr class="st-exp"><td colspan="${n}">${detailHtml(g, false)}</td></tr>` : "")).join("");
    return `<div class="st-h"><h3>要約の結果</h3><span class="note">1グループが1行。行を押すと、元データを開きます</span><span class="spacer"></span>` +
      `<button class="small" data-stcsv="long">CSV で保存</button></div><div class="st-tw"><table class="st-t st-res"><thead><tr>${sumHead()}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  // 横に並べる：行は行属性、列は表と同じ段の順（項目より上の条件 → 項目 → 項目より下の条件）
  function wideModel() {
    const rowCols = sm.gcols.filter((c) => c.kind === "attr");
    // 見出しの段：縦持ちデータで項目の列より前にある条件は項目の上、後ろにある条件は項目の下
    const condG = sm.gcols.filter((c) => c.kind === "cond");
    const levels = [...condG.filter((c) => c.pos < sm.itemPos), { kind: "item" }, ...condG.filter((c) => c.pos > sm.itemPos)];
    const colKey = (g) => levels.map((l) => l.kind === "item" ? g.item.id : g.vals[l.key]).join("\u0001");
    const rowKey = (g) => rowCols.map((c) => g.vals[c.key]).join("\u0001");
    const rank = (l, g) => l.kind === "item" ? g.item.order : sm.rank(l, g.vals[l.key]);
    const colsMap = new Map(), rowsMap = new Map(), cell = new Map();
    for (const g of sm.groups) {
      if (!colsMap.has(colKey(g))) colsMap.set(colKey(g), g);
      if (!rowsMap.has(rowKey(g))) rowsMap.set(rowKey(g), g);
      cell.set(rowKey(g) + "\u0002" + colKey(g), g);
    }
    const cmp = (ls) => (a, b) => { for (const l of ls) { const d = rank(l, a) - rank(l, b); if (d) return d; } return 0; };
    const colList = [...colsMap.values()].sort(cmp(levels)), rowList = [...rowsMap.values()].sort(cmp(rowCols));
    const label = (l, g) => l.kind === "item" ? itemLabel(g.item) : (g.vals[l.key] || "");
    return { rowCols, levels, colList, rowList, colKey, rowKey, cell, label };
  }
  function cellText(g) {
    if (!g) return "";
    if (!g.num) return freqText(g) || "—";
    const ks = chosenStats();
    return ks.length === 1 ? statVal(g, ks[0]) : `n=${g.n}`;
  }
  function wideNote() {
    const ks = chosenStats();
    if (ks.length > 1) return "";
    return `値は ${ks.length ? STAT_HEAD[ks[0]] : "n"}。`;
  }
  // 統計量を2つ以上選んだときは、数値の項目の列を統計量ごとの列に分ける（見出しの一番下の段が統計量）
  function wideStatCols(w) {
    const ks = chosenStats(), multi = ks.length >= 2;
    const wid = (g) => multi && g.num ? ks.length : 1;
    const statRow = multi && w.colList.some((g) => g.num);
    return { ks, multi, wid, statRow, HH: w.levels.length + (statRow ? 1 : 0) };
  }
  function wideResultHtml() {
    const w = wideModel(), H = w.levels.length;
    // 見出し：段ごとに、上の段から同じ値が続く列を横に結合する
    // 下の段がすべて空の列（例: 反復の掛からない葉数）は、見出しを下まで伸ばす
    let thead = "";
    const sc = wideStatCols(w), HH = sc.HH;
    const bottom = (g) => sc.statRow && g.num ? H : HH; // 見出しの段が使える下端（数値の項目は統計量の段の上まで）
    const covered = Array.from({ length: H }, () => new Array(w.colList.length).fill(false));
    const emptyBelow = (g, l) => w.levels.slice(l + 1).every((x) => !w.label(x, g));
    for (let l = 0; l < H; l++) {
      let tr = "";
      if (l === 0) tr += (w.rowCols.length ? w.rowCols.map((c) => `<th class="k hb" rowspan="${HH}">${e(c.name)}</th>`).join("") : `<th class="k hb" rowspan="${HH}"></th>`);
      for (let i = 0; i < w.colList.length;) {
        if (covered[l][i]) { i++; continue; }
        const pre = (g) => w.levels.slice(0, l + 1).map((x) => w.label(x, g)).join("\u0001");
        let j = i + 1;
        while (j < w.colList.length && !covered[l][j] && pre(w.colList[j]) === pre(w.colList[i])) j++;
        const part = w.colList.slice(i, j), lv = w.levels[l];
        const span = part.reduce((a, g) => a + sc.wid(g), 0), bt = bottom(part[0]);
        const down = part.every((g) => emptyBelow(g, l) && bottom(g) === bt) ? bt - l : 1;
        if (down > 1) for (let k = l + 1; k < H; k++) for (let c = i; c < j; c++) covered[k][c] = true;
        tr += `<th class="${span > 1 ? "span" : ""}${l + down === HH ? " hb" : ""}" colspan="${span}"${down > 1 ? ` rowspan="${down}"` : ""}>${e(w.label(lv, w.colList[i]))}</th>`;
        i = j;
      }
      thead += `<tr>${tr}</tr>`;
    }
    if (sc.statRow) thead += `<tr>${w.colList.filter((g) => g.num).map(() => sc.ks.map((k) => `<th class="sth hb${k === "na" || k === "todo" ? " g" : ""}">${STAT_HEAD[k]}</th>`).join("")).join("")}</tr>`;
    const ncol = (w.rowCols.length || 1) + w.colList.reduce((a, g) => a + sc.wid(g), 0);
    const body = w.rowList.map((rg, ri) => {
      let open = null;
      const tds = w.colList.map((cg) => {
        const g = w.cell.get(w.rowKey(rg) + "\u0002" + w.colKey(cg));
        if (!g) return `<td></td>`.repeat(sc.wid(cg));
        const idx = sm.groups.indexOf(g), on = g.key === sx.sel;
        if (on) open = g;
        const td = (txt, k) => `<td class="v${on ? " selcell" : ""}${g.todo ? " todo" : ""}${k ? " s-" + k : ""}" data-g="${idx}" title="${e(gLabel(g))}${k ? `・${STAT_HEAD[k]}` : ""}（押すと元データを開く）${g.todo ? `\n未入力 ${g.todo}` : ""}">${e(txt)}</td>`;
        return sc.multi && g.num ? sc.ks.map((k) => td(statVal(g, k), k)).join("") : td(cellText(g));
      }).join("");
      const head = w.rowCols.length ? w.rowCols.map((c) => `<td class="a">${e(rg.vals[c.key] || "—")}</td>`).join("") : `<td class="a">全体</td>`;
      return `<tr class="${ri === w.rowList.length - 1 ? "lastrow" : ""}${open ? " has-exp" : ""}">${head}${tds}</tr>` +
        (open ? `<tr class="st-exp"><td colspan="${ncol}">${detailHtml(open, true)}</td></tr>` : "");
    }).join("");
    const todo = sm.groups.some((g) => g.todo);
    return `<div class="st-h"><h3>要約の結果</h3><span class="note">値を押すと、要約と元データを開きます</span><span class="spacer"></span>` +
      `<button class="small" data-stcsv="wide">CSV で保存</button><button class="small" data-stcopy title="表計算ソフトや Word に貼り付けられる形でコピー">表をコピー</button></div>` +
      `<div class="st-tw"><table class="st-wide"><thead>${thead}</thead><tbody>${body}</tbody></table></div>` +
      `<p class="st-tnote">${wideNote()}` + (sm.gcols.length < sm.cols.length ? `まとめる列に入れていない列（${sm.cols.filter((c) => !sm.gcols.some((g) => g.key === c.key)).map((c) => e(c.name)).join("・")}）は、まとめて計算しています。` : "") + `</p>` +
      (todo ? `<p class="st-warn">⚠ 未入力が残っている値があります（橙の値）。入力が終わると値が変わります。</p>` : "");
  }
  // 横に並べた表を、行列（文字）にする（コピー・CSV 用）
  function wideMatrix() {
    const w = wideModel(), H = w.levels.length, sc = wideStatCols(w), out = [];
    const rep = (g, x) => new Array(sc.wid(g)).fill(x);
    const lead = (l) => w.rowCols.length ? w.rowCols.map((c) => l === sc.HH - 1 ? c.name : "") : [""];
    for (let l = 0; l < H; l++) out.push([...lead(l), ...w.colList.flatMap((g) => rep(g, w.label(w.levels[l], g)))]);
    if (sc.statRow) out.push([...lead(H), ...w.colList.flatMap((g) => g.num ? sc.ks.map((k) => STAT_HEAD[k]) : [""])]);
    for (const rg of w.rowList) out.push([...(w.rowCols.length ? w.rowCols.map((c) => rg.vals[c.key]) : ["全体"]),
      ...w.colList.flatMap((cg) => {
        const g = w.cell.get(w.rowKey(rg) + "\u0002" + w.colKey(cg));
        if (!g) return rep(cg, "");
        return sc.multi && g.num ? sc.ks.map((k) => statVal(g, k)) : [cellText(g)];
      })]);
    return out;
  }
  function longMatrix() {
    const ks = chosenStats();
    return [[...sm.gcols.map((c) => c.name), ITEM_COL, UNIT_COL, ...ks.map((k) => STAT_HEAD[k]), ...(anyFreq() ? ["度数"] : [])],
      ...sm.groups.map((g) => [...sm.gcols.map((c) => g.vals[c.key]), iname(g.item), unitOf(g.item), ...ks.map((k) => statVal(g, k)),
                               ...(anyFreq() ? [g.num ? "" : freqText(g)] : [])])];
  }

  /* 図：項目ごと（まとめる列のうち横軸・色に使わない列は、さらに別の図）に、個々の値の点と、平均（中央値）・誤差棒を描く */
  function graphAxes() {
    const ks = sm.gcols.map((c) => c.key);
    const x = sx.gx != null && (sx.gx === "" || ks.includes(sx.gx)) ? sx.gx : (sm.gcols.find((c) => c.kind === "cond") || sm.gcols.find((c) => c.kind === "attr"))?.key ?? "";
    const c = sx.gc != null && (sx.gc === "" || ks.includes(sx.gc)) && sx.gc !== x ? sx.gc : (sm.gcols.find((k) => k.kind === "attr" && k.key !== x))?.key ?? "";
    return { x, c, rest: sm.gcols.filter((k) => k.key !== x && k.key !== c) };
  }
  function niceTicks(lo, hi) {
    const span = hi - lo || 1, raw = span / 5, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p;
    const step = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p, out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return { out, step };
  }
  // allSers: 色に使う列の値のすべて（凡例と同じ順）。色はこの順で決め、どの図でも同じ値は同じ色にする
  function facetSvg(gs, xcol, ccol, title, allSers) {
    const W = 440, H = 260, L = 52, R = 12, T = 12, B = 62;
    const ctr = (g) => sx.center === "median" ? g.median : g.mean;
    const lohi = (g) => sx.center === "median" ? [g.min, g.max] : sx.err === "none" ? [ctr(g), ctr(g)] : [ctr(g) - (sx.err === "se" ? g.se : g.sd), ctr(g) + (sx.err === "se" ? g.se : g.sd)];
    const ys = gs.flatMap((g) => [...g.recs.filter((r) => g.good.has(r)).map((r) => +r.v), ...lohi(g).filter(Number.isFinite)]);
    if (!ys.length) return "";
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const xr = xcol ? (v) => sm.rank(xcol, v) : () => 0, cr = ccol ? (v) => sm.rank(ccol, v) : () => 0;
    const cats = [...new Set(gs.map((g) => xcol ? g.vals[xcol.key] : ""))].sort((a, b) => xr(a) - xr(b));
    const sers = [...new Set(gs.map((g) => ccol ? g.vals[ccol.key] : ""))].sort((a, b) => cr(a) - cr(b));
    const cw = (W - L - R) / cats.length, sw = Math.min(46, cw / (sers.length + 0.6));
    const cx = (g) => { const ci = cats.indexOf(xcol ? g.vals[xcol.key] : ""), si = sers.indexOf(ccol ? g.vals[ccol.key] : ""); return L + cw * (ci + 0.5) + (si - (sers.length - 1) / 2) * sw; };
    const colorOf = (g) => SERIES[Math.max(0, allSers.indexOf(ccol ? g.vals[ccol.key] : "")) % SERIES.length];
    const { out: ticks } = niceTicks(lo, hi);
    const it = gs[0].item;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="st-chart" role="img" aria-label="${e(title)}">`;
    for (const v of ticks) s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="tick" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    s += `<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
    if (xcol) cats.forEach((c, i) => { s += `<text class="cat" x="${L + cw * (i + 0.5)}" y="${H - B + 36}" text-anchor="middle">${e(c || "—")}</text>`; });
    for (const g of gs) {
      const x = cx(g), col = colorOf(g), idx = sm.groups.indexOf(g), [a, b] = lohi(g), m = ctr(g), half = Math.min(14, sw * 0.36);
      if (g.key === sx.sel) s += `<rect class="hl" x="${x - sw / 2 + 2}" y="${T}" width="${sw - 4}" height="${H - T - B}" rx="3"/>`;
      const pts = g.recs.filter((r) => g.good.has(r));
      pts.forEach((r, k) => {
        const jx = pts.length > 1 ? x - half * 0.8 + (half * 1.6 * k) / (pts.length - 1) : x;
        s += `<circle class="pt" style="--c:${col}" cx="${jx}" cy="${y(+r.v)}" r="3.6"><title>${e(sm.cols.filter((c) => c.kind === "attr" && !isEmpty(r.vals[c.key])).map((c) => r.vals[c.key]).join(" | "))}：${e(r.v)} ${e(unitOf(it))}</title></circle>`;
      });
      if (Number.isFinite(m)) {
        // 押せる範囲：誤差棒の端から端まで（値が1つで SD が出ないときは、平均の線のまわりだけ）
        const ends = [a, b, m].filter(Number.isFinite).map(y), top = Math.min(...ends), bot = Math.max(...ends);
        s += `<rect class="hit" data-g="${idx}" x="${x - half - 4}" y="${top - 6}" width="${2 * half + 8}" height="${bot - top + 12}"><title>${e(gLabel(g))}：${sx.center === "median" ? "中央値" : "平均"} ${fmt(m, sx.center === "median" ? medDig(g) : g.dig)}（押すと要約と元データ）</title></rect>`;
        s += `<g class="bar" style="--c:${col}" data-g="${idx}">` + (a !== b && Number.isFinite(a) && Number.isFinite(b) ?
          `<line x1="${x}" x2="${x}" y1="${y(a)}" y2="${y(b)}"/><line x1="${x - 5}" x2="${x + 5}" y1="${y(a)}" y2="${y(a)}"/><line x1="${x - 5}" x2="${x + 5}" y1="${y(b)}" y2="${y(b)}"/>` : "") +
          `<line class="ctr" x1="${x - half}" x2="${x + half}" y1="${y(m)}" y2="${y(m)}"/></g>`;
      }
      const extra = [g.na ? `NA ${g.na}` : "", g.todo ? `未入力 ${g.todo}` : ""].filter(Boolean).join(" ");
      s += `<text class="nlab${g.todo ? " todo" : ""}" x="${x}" y="${H - B + 15}" text-anchor="middle">n=${g.n}</text>` +
        (extra ? `<text class="nlab sub${g.todo ? " todo" : ""}" x="${x}" y="${H - B + (xcol ? 54 : 30)}" text-anchor="middle">${extra}</text>` : "");
    }
    const my = T + (H - T - B) / 2;
    s += `<text class="ylab" x="12" y="${my}" transform="rotate(-90 12 ${my})" text-anchor="middle">${e(itemLabel(it))}</text></svg>`;
    return s;
  }
  function graphHtml() {
    const ax = graphAxes(), xcol = sm.gcols.find((c) => c.key === ax.x), ccol = sm.gcols.find((c) => c.key === ax.c);
    const facets = new Map();
    for (const g of sm.groups) {
      if (!g.num) continue;
      const key = [g.item.id, ...ax.rest.map((c) => g.vals[c.key])].join("\u0001");
      if (!facets.has(key)) facets.set(key, { title: [iname(g.item), ...ax.rest.map((c) => `${c.name} ${g.vals[c.key] || "—"}`)].join("・"), gs: [] });
      facets.get(key).gs.push(g);
    }
    const skipped = [...new Set(sm.groups.filter((g) => !g.num).map((g) => iname(g.item)))];
    const sers = ccol ? [...new Set(sm.groups.map((g) => g.vals[ccol.key]))].sort((a, b) => sm.rank(ccol, a) - sm.rank(ccol, b)) : [""];
    const legend = ccol ? sers.map((v, i) => `<span><i style="--c:${SERIES[i % SERIES.length]}"></i>${e(v || "—")}</span>`).join("") : "";
    const ctrName = sx.center === "median" ? "中央値" : "平均";
    const errName = sx.center === "median" ? "最小〜最大" : sx.err === "none" ? "" : sx.err === "se" ? "±SE" : "±SD";
    const sel = sm.groups.find((g) => g.key === sx.sel);
    return `<div class="st-h"><h3>要約の結果</h3><span class="note">${ctrName}の横線を押すと、要約と元データを開きます</span></div>` +
      `<div class="st-legend">${legend}<span class="note">点 = 個々の値 ／ 横線 = ${ctrName}${errName ? ` ／ 縦線 = ${errName}` : ""}</span></div>` +
      (facets.size ? `<div class="st-charts">${[...facets.values()].map((f) => `<div class="st-facet"><div class="fh">${e(f.title)}</div>${facetSvg(f.gs, xcol, ccol, f.title, sers)}</div>`).join("")}</div>`
                   : `<div class="st-empty">図にできる数値の項目がありません。</div>`) +
      (skipped.length ? `<p class="st-tnote">${skipped.map(e).join("・")}は数値でないため、図にしません（表で件数を見られます）。</p>` : "") +
      (sel ? `<div class="st-gdetail">${detailHtml(sel, true)}</div>` : "");
  }
  // 処理の途中のデータ（縦持ちデータ・絞り込み・グループ分け）
  function stepDataHtml(step) {
    const list = step === 0 ? sm.recs : step === 1 ? sm.filtered : sm.groups.flatMap((g) => g.recs.filter((r) => !isEmpty(r.v)).map((r) => ({ r, g })));
    let prev = null, body = "";
    for (const x of list.slice(0, STAT_PREVIEW_MAX)) {
      const r = x.r || x;
      if (x.g && x.g !== prev) { body += `<tr><td colspan="${recCols()}" style="background:var(--panel-2);font-weight:600;font-size:12px">${e(gLabel(x.g))}</td></tr>`; prev = x.g; }
      body += `<tr>${recCells(r)}</tr>`;
    }
    const title = ["縦持ちデータ", "絞り込んだデータ", "グループに分けたデータ"][step];
    return `<div class="st-h"><h3>${title}</h3><span class="note">${list.length} レコード${list.length > STAT_PREVIEW_MAX ? `（先頭 ${STAT_PREVIEW_MAX} レコードを表示）` : ""}</span><span class="spacer"></span>` +
      `<button class="link" data-ststep="3">要約に戻る</button></div><div class="st-tw"><table class="st-t"><thead><tr>${recHead()}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function flowHtml() {
    const steps = [["縦持ちデータ", sm.recs.length, "レコード"], ["絞り込み", sm.filtered.length, "レコード"], ["グループ分け", sm.groups.length, "グループ"], ["要約", sm.groups.length, "行"]];
    return `<div class="st-flow">${steps.map(([nm, n, u], i) => (i ? `<span class="arrow">→</span>` : "") +
      `<button class="${i === sx.step ? "on" : ""}" data-ststep="${i}" title="押すと、この段階のデータを表示">${nm} <b>${n}</b>${u}</button>`).join("")}</div>`;
  }
  function renderSide() {
    const cols = sm.cols, on = new Set(sm.gcols.map((c) => c.key));
    const valsText = (c) => c.kind === "cond" ? c.order.join("・") : `${c.order.length} 種類`;
    const row = (c) => `<label class="st-gcol${c.kind === "cond" ? " cc" : ""}"${c.kind === "cond" ? ` style="--h:${c.h}"` : ""}><input type="checkbox" data-gcol="${e(c.key)}"${on.has(c.key) ? " checked" : ""}>` +
      `<span class="nm ${c.kind}">${e(c.name)}</span><span class="vals">${e(valsText(c))}</span></label>`;
    const attrs = cols.filter((c) => c.kind === "attr"), conds = cols.filter((c) => c.kind === "cond");
    els.group.innerHTML = `<div class="st-glabel">行属性</div>${attrs.map(row).join("") || `<div class="none">行属性がありません</div>`}` +
      `<div class="st-glabel">条件</div>${conds.map(row).join("") || `<div class="none">条件がありません</div>`}` +
      `<div class="st-glabel">項目</div><label class="st-gcol lock" title="項目は常にまとめます（違う項目どうしの平均は意味がないため）"><input type="checkbox" checked disabled><span class="nm item">${ITEM_COL}</span>` +
      `<span class="vals">${e(sm.items.map(iname).join("・"))}</span></label>`;
    els.groupCount.textContent = `${sm.groups.length} グループ`;
    els.stats.innerHTML = STAT_DEFS.map(([k, nm]) => `<button class="${sx.stats.includes(k) ? "on" : ""}" data-stat="${k}" aria-pressed="${sx.stats.includes(k)}">${nm}</button>`).join("");
    // 図の設定（図のときだけ）
    const ax = graphAxes(), opt = (sel, ex) => `<option value="">なし</option>` + sm.gcols.filter((c) => c.key !== ex).map((c) => `<option value="${e(c.key)}"${c.key === sel ? " selected" : ""}>${e(c.name)}</option>`).join("");
    const seg = (attr, cur, list) => `<div class="seg">${list.map(([v, nm]) => `<button class="${cur === v ? "on" : ""}" ${attr}="${v}">${nm}</button>`).join("")}</div>`;
    els.graphSec.hidden = sx.view !== "graph";
    els.graph.innerHTML = `<div class="st-frow"><span class="lab">横軸</span><select class="st-sel" data-gx>${opt(ax.x, ax.c)}</select></div>` +
      `<div class="st-frow"><span class="lab">色</span><select class="st-sel" data-gc>${opt(ax.c, ax.x)}</select></div>` +
      `<div class="st-frow"><span class="lab">中心</span>${seg("data-center", sx.center, [["mean", "平均"], ["median", "中央値"]])}</div>` +
      (sx.center === "mean" ? `<div class="st-frow"><span class="lab">誤差棒</span>${seg("data-err", sx.err, [["sd", "SD"], ["se", "SE"], ["none", "なし"]])}</div>` :
                              `<p class="hint" style="margin:2px 0 0">中央値のときは、縦線で最小〜最大を示します。</p>`);
    // 絞り込み：列 = 値（複数はすべてを満たす行）
    const valueOpts = (key, cur) => cols.find((x) => x.key === key).order.map((v) => `<option${v === cur ? " selected" : ""}>${e(v)}</option>`).join("");
    els.filter.innerHTML = sm.filters.map((f, i) => `<div class="st-frow"><select class="st-sel" data-fkey="${i}">${cols.map((c) => `<option value="${e(c.key)}"${c.key === f.key ? " selected" : ""}>${e(c.name)}</option>`).join("")}</select>` +
      `<span class="eq">=</span><select class="st-sel" data-fval="${i}">${valueOpts(f.key, f.val)}</select><button class="xdel" data-fdel="${i}" title="この絞り込みを外す">×</button></div>`).join("") +
      (cols.length ? `<button class="add" data-fadd><b>＋</b>絞り込みを追加</button>` : "");
  }
  function render() {
    model();
    if (sx.sel && !sm.groups.some((g) => g.key === sx.sel)) sx.sel = null;
    renderSide();
    const v = els.view;
    const keepScroll = v.querySelector(".st-scroll")?.scrollTop ?? 0;
    const seg = `<div class="seg">${[["wide", "横に並べる"], ["long", "縦に並べる"], ["graph", "図にする"]].map(([k, nm]) => `<button class="${sx.view === k ? "on" : ""}" data-stview="${k}">${nm}</button>`).join("")}</div>`;
    let inner;
    if (!sm.items.length) inner = `<div class="st-empty">${host.emptyText.noItems}</div>`;
    else if (!sm.recs.length) inner = `<div class="st-empty">${host.emptyText.noValues}</div>`;
    else inner = flowHtml() + (sx.step < 3 ? stepDataHtml(sx.step) : sx.view === "long" ? longResultHtml() : sx.view === "graph" ? graphHtml() : wideResultHtml());
    v.innerHTML = `<div class="st-bar"><span class="lab">結果の見せ方</span>${seg}</div><div class="st-scroll">${inner}</div>`;
    v.querySelector(".st-scroll").scrollTop = keepScroll;
  }
  function changed() { render(); host.onChange(); }
  // 絞り込みの値が未選択なら、その列の最初の値にする
  function fillFilterDefaults() {
    for (const f of sx.filters) {
      if (f.val != null) continue;
      const c = sm.cols.find((x) => x.key === f.key);
      f.val = c?.order[0] ?? null;
    }
  }
  els.side.addEventListener("change", (ev) => {
    const t = ev.target, d = t.dataset;
    if (d.gcol != null) {
      const cur = new Set(sm.gcols.map((c) => c.key));
      if (t.checked) cur.add(d.gcol); else cur.delete(d.gcol);
      sx.group = sm.cols.map((c) => c.key).filter((k) => cur.has(k));
    } else if (d.gx != null) { sx.gx = t.value; if (sx.gc === t.value) sx.gc = null; }
    else if (d.gc != null) sx.gc = t.value;
    else if (d.fkey != null) sx.filters[+d.fkey] = { key: t.value, val: null };
    else if (d.fval != null) sx.filters[+d.fval].val = t.value;
    else return;
    fillFilterDefaults();
    sx.sel = null;
    changed();
  });
  els.side.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.stat) sx.stats = sx.stats.includes(d.stat) ? sx.stats.filter((k) => k !== d.stat) : [...sx.stats, d.stat];
    else if (d.center) sx.center = d.center;
    else if (d.err) sx.err = d.err;
    else if (d.fadd != null) { sx.filters.push({ key: sm.cols[0].key, val: null }); fillFilterDefaults(); sx.sel = null; }
    else if (d.fdel != null) sx.filters.splice(+d.fdel, 1);
    else return;
    changed();
  });
  els.view.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-stview], [data-ststep], [data-g], [data-stclose], [data-stcsv], [data-stcopy]");
    if (!t) return;
    const d = t.dataset;
    if (d.stview) { sx.view = d.stview; sx.step = 3; }
    else if (d.ststep != null) sx.step = +d.ststep;
    else if (d.stclose != null) sx.sel = null;
    else if (d.g != null) { const g = sm.groups[+d.g]; sx.sel = g && g.key !== sx.sel ? g.key : null; }
    else if (d.stcsv) {
      const m = d.stcsv === "wide" ? wideMatrix() : longMatrix();
      host.download(`${host.fileBase()}_summary.csv`, toCsv(m[0], m.slice(1)), "text/csv;charset=utf-8");
      return;
    } else if (d.stcopy != null) {
      const m = wideMatrix();
      navigator.clipboard.writeText(toTsv(m[0], m.slice(1))).then(() => host.toast("表をコピーしました（表計算ソフトや Word に貼り付けられます）"), () => host.toast("コピーできませんでした"));
      return;
    }
    changed();
  });

  return { render, model, wideMatrix, longMatrix, graphHtml, get sm() { return sm; } };
}
