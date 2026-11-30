/*
 * Weft Lab の画面：データの画面の描画（データセットの一覧・まとめ・名前をそろえる・型をそろえる・縦持ちで確認）。
 */
import { TYPE_NAMES, VALUE_COL } from "../../shared/long.js";
import { NA_VAL, SEP, filterLong, itemKey } from "../join.js";
import { $, esc } from "../../shared/ui/dom.js";
import { LONG_PREVIEW, VALS_FOLD, changed, dsColor, fmt, site, ui, view, work } from "./core.js";
import { renderDb } from "./dbview.js";

/* ---------- データの画面の描画（一覧・まとめ・名前と型の表・縦持ちで確認） ---------- */
export function renderSide() {
  const ds = work.datasets, n = ds.filter((d) => d.on !== false).length;
  $("dsCount").textContent = ds.length ? `${ds.length} 件・使うのは ${n} 件` : "";
  $("dsList").innerHTML = ds.length ? ds.map((d, i) => {
    const rowNos = new Set(d.rows.map((r) => r[d.columns.findIndex((c) => c.role === "row")])).size;
    return `<div class="ds ${d.on === false ? "off" : ""}" style="--c:${dsColor(i)}" data-i="${i}" draggable="${ds.length > 1}" title="${ds.length > 1 ? "ドラッグで並べ替え" : ""}">
      <input type="checkbox" ${d.on === false ? "" : "checked"} data-on="${i}" title="使う／使わない" aria-label="「${esc(d.title)}」を使う">
      <div class="t" title="${esc(d.title)}">${esc(d.title || "（表題なし）")}</div>
      <button class="x" data-del="${i}" title="一覧から外す" aria-label="「${esc(d.title)}」を一覧から外す">✕</button>
      <div class="m"><span>${esc(d.fileName)}</span><code title="${esc(d.id)}">${esc(d.id.slice(0, 8))}</code></div>
      <div class="m"><span>${fmt(rowNos)} 行番号・${fmt(d.rows.length)} 行</span></div>
    </div>`;
  }).join("") : `<div class="dsempty">まだデータセットがありません。<br>「読み込む → サーバーから」か下のボタンで、Warp Lab からアップロードされたデータを探して加えてください（複数選べる）。</div>`;
  const j = view.j, keys = new Set(j.rows.map((r) => r[0] + SEP + r[1]));
  const items = new Set(j.rows.map((r) => r.at(-4) + SEP + r.at(-2)));
  const a = work.align, nAlign = Object.keys(a.cols).length + Object.keys(a.items).length + Object.keys(a.values).length;
  $("summary").innerHTML = `<dt>行</dt><dd>${fmt(j.rows.length)} 行（データセット＋行番号 ${fmt(keys.size)}）</dd>` +
    `<dt>分類の列</dt><dd>${j.classCols.length ? j.classCols.map(esc).join("・") : "なし"}</dd>` +
    `<dt>項目</dt><dd>${fmt(items.size)}（項目と単位の組）</dd>` +
    `<dt>そろえ方</dt><dd>名前 ${nAlign} 件・型 ${Object.keys(a.types).length} 件</dd>` +
    (j.converted.length ? `<dt>NA にした値</dt><dd style="color:var(--warn)">${fmt(j.converted.length)} 件（型をそろえて読めなかった値）</dd>` : "");
}
export function setBadge(el, n) { el.textContent = n; el.classList.toggle("zero", !n); }
export function renderBadges() {
  const { names, types } = view.pending, all = names + types;
  setBadge($("badgeNames"), names);
  setBadge($("badgeTypes"), types);
  $("modeBadge").hidden = !all;
  $("modeBadge").textContent = all;
  $("modeBadge").title = `そろえていない名前 ${names}・型 ${types}`;
}
export function renderSub() {
  if (ui.sub === "db" && !site.dbs.length) ui.sub = "names"; // 組織の設定がなければ「DB と連携」のタブはない
  $("tabDb").hidden = !site.dbs.length;
  document.querySelectorAll(".subbar .ptabs button").forEach((b) => { b.classList.toggle("on", b.dataset.sub === ui.sub); b.setAttribute("aria-selected", b.dataset.sub === ui.sub); });
  for (const k of ["names", "types", "long", "db"]) $("v-" + k).hidden = k !== ui.sub;
  if (ui.sub === "names") renderNames();
  else if (ui.sub === "types") renderTypes();
  else if (ui.sub === "db") renderDb();
  else renderLong();
  const a = work.align;
  $("longTools").hidden = ui.sub !== "long";
  // 縦持ちで確認は、表だけを専用の領域でスクロールさせる（見出しの行を動かさない）
  $("dataRoot").classList.toggle("fill", ui.sub === "long");
  $("subRight").hidden = ui.sub === "long";
  $("subRight").textContent = ui.sub === "names" ? `そろえ方 ${Object.keys(a.cols).length + Object.keys(a.items).length + Object.keys(a.values).length} 件`
    : ui.sub === "types" ? `そろえていない型 ${view.pending.types} 件`
    : ui.sub === "db" ? `横に付けた列 ${Object.values(view.link).reduce((n, r) => n + r.added.length, 0)} 列` : "";
}
/* 名前をそろえる：名前 × データセットの表。右の欄に書いた名前にそろえる */
export function renderNames() {
  const { names, j } = view, ds = work.datasets, on = ds.map((d, i) => i).filter((i) => ds[i].on !== false);
  $("onlyPart").checked = ui.onlyPart;
  $("problems").hidden = !j.problems.length;
  $("problems").innerHTML = j.problems.map((p) => "・" + esc(p)).join("<br>");
  const cols = on.length + 3;
  const head = (first) => `<thead><tr><th>${first}</th>${on.map((i) => `<th class="dcol"><span class="dname" title="${esc(ds[i].title)}"><span class="dot" style="--c:${dsColor(i)}"></span>${esc(shortTitle(ds[i].title))}</span></th>`).join("")}<th>そろえた名前</th><th>状態</th></tr></thead>`;
  const has = (h) => on.map((i) => `<td class="dcol">${h[i] ? `<span class="has" style="--c:${dsColor(i)}">${fmt(h[i])}</span>` : `<span class="none">—</span>`}</td>`).join("");
  const status = (r) => r.to ? `<span class="st-merged">「${esc(r.to)}」にそろえる</span>`
    : r.covered >= r.of ? `<span class="st-all">すべてにある</span>` : `<span class="st-part">${r.covered} / ${r.of} にだけある</span>`;
  const to = (r, kind, key, ph) => `<td class="to ${r.to ? "changed" : ""}"><div class="wrap"><span class="arrow">→</span><input type="text" value="${esc(r.to)}" placeholder="${esc(ph)}（そのまま）" data-kind="${kind}" data-key="${esc(key)}" aria-label="${esc(ph)} をそろえる名前"></div></td>`;
  const show = (r) => !ui.onlyPart || r.to || r.covered < r.of;
  const none = `<tr><td colspan="${cols}" class="none" style="text-align:center;padding:14px">${on.length ? (ui.onlyPart ? "すべてのデータセットにある名前だけです" : "ありません") : "データセットがありません"}</td></tr>`;
  const body = (rows) => rows.join("") || none;
  $("tCols").innerHTML = head("元の名前") + `<tbody>${body(names.cols.filter(show).map((r) =>
    `<tr><td class="nm">${esc(r.n)}</td>${has(r.has)}${to(r, "cols", r.n, r.n)}<td class="st">${status(r)}</td></tr>`))}</tbody>`;
  $("tItems").innerHTML = head("元の項目") + `<tbody>${body(names.items.filter(show).map((r) =>
    `<tr><td class="nm">${esc(r.n)}<span class="u">${r.u ? `(${esc(r.u)})` : "単位なし"}</span></td>${has(r.has)}${to(r, "items", itemKey(r.n, r.u), r.n)}<td class="st">${status(r)}</td></tr>`))}</tbody>`;
  // 値の種類が多い列（個体の ID など）は、たたんでおく（そろえる値は少ないはずなので、開いたときだけ並べる）
  $("tVals").innerHTML = head("元の値") + `<tbody>${body(names.values.map((g) => {
    const rows = g.vals.filter(show);
    if (!rows.length) return "";
    const many = g.vals.length > VALS_FOLD && !ui.openVals.has(g.col);
    const toggle = g.vals.length > VALS_FOLD ? ` <button class="link" data-fold="${esc(g.col)}">${many ? `${fmt(rows.length)} 個の値を表示` : "たたむ"}</button>` : "";
    return `<tr class="vgroup"><td colspan="${cols}">${esc(g.col)}${g.vals.length > VALS_FOLD ? `<span style="font-weight:400;margin-left:8px">値が ${fmt(g.vals.length)} 種類</span>` : ""}${toggle}</td></tr>` +
      (many ? "" : rows.map((r) =>
        `<tr><td class="nm" style="padding-left:22px">${esc(r.n)}</td>${has(r.has)}${to(r, "values", g.col + SEP + r.n, r.n)}<td class="st">${status(r)}</td></tr>`).join(""));
  }).filter(Boolean))}</tbody>`;
}
export const shortTitle = (t) => (t || "（表題なし）").length > 14 ? t.slice(0, 13) + "…" : t || "（表題なし）";
/* 型をそろえる：型が混ざっている項目ごとのカード */
export function renderTypes() {
  const { types, j } = view, ds = work.datasets;
  if (!types.length) { $("typeCards").innerHTML = `<div class="empty">型が混ざっている項目はありません</div>`; return; }
  $("typeCards").innerHTML = types.map((x) => {
    const na = new Map();
    for (const c of j.converted) if (c.item === x.n && c.unit === x.u) na.set(c.value, (na.get(c.value) || 0) + 1);
    return `<div class="tcard">
      <div class="head"><b>${esc(x.n)}</b><span style="color:var(--faint)">${x.u ? esc(x.u) : "単位なし"}</span><div class="spacer"></div>
        <span style="font-size:12px;color:var(--muted)">つないだデータでの型</span>
        <select data-type="${esc(x.key)}" aria-label="${esc(x.n)} の型"><option value="">そのまま（混ざったまま）</option>${TYPE_NAMES.map((t) => `<option ${t === x.want ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      <table>${x.per.map((p) => `<tr><td><span class="dot" style="--c:${dsColor(p.ds)}"></span> ${esc(ds[p.ds].title)}</td><td>${p.types.map((t) => `${esc(t.type)} ${fmt(t.count)} 件`).join("・")}</td>
        <td class="samples">${esc(p.types.flatMap((t) => t.samples).slice(0, 6).join("・"))}</td></tr>`).join("")}</table>
      ${na.size ? `<div class="na">${esc(x.want)}にすると NA になる値：${[...na].map(([v, n]) => `<code>${esc(v)}</code>（${fmt(n)} 件）`).join("・")}</div>` : ""}
    </div>`;
  }).join("");
}
/* 縦持ちで確認：絞り込んだ行の先頭 LONG_PREVIEW 行。CSV・コピーは絞り込みに関係なく全体 */
export function renderLongFilter() {
  const { j } = view, f = ui.lf, ds = work.datasets, n = j.header.length;
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(label)}</option>`;
  // データセット（使うものだけ）。選んでいたものがなくなったら外す
  const on = ds.filter((d) => d.on !== false);
  if (f.ds && !on.some((d) => d.id === f.ds)) f.ds = "";
  $("lfDs").innerHTML = opt("", "データセット：すべて", f.ds) + on.map((d) => opt(d.id, d.title || d.fileName, f.ds)).join("");
  // 項目（項目と単位の組。出てきた順）
  const items = new Map();
  for (const r of j.rows) { const k = itemKey(r[n - 4], r[n - 2]); if (!items.has(k)) items.set(k, r[n - 2] ? `${r[n - 4]} (${r[n - 2]})` : r[n - 4]); }
  if (f.item && !items.has(f.item)) f.item = "";
  $("lfItem").innerHTML = opt("", "項目：すべて", f.item) + [...items].map(([k, label]) => opt(k, label, f.item)).join("");
  // 分類の列と、その値（出てきた順。NA があれば最後に）
  if (f.col && !j.classCols.includes(f.col)) { f.col = ""; f.val = ""; }
  $("lfCol").innerHTML = opt("", "分類の列：選ばない", f.col) + j.classCols.map((c) => opt(c, c, f.col)).join("");
  $("lfVal").hidden = !f.col;
  if (f.col) {
    const ci = j.header.indexOf(f.col), vals = new Set();
    let hasNa = false;
    for (const r of j.rows) { if (r[ci] === null) hasNa = true; else vals.add(r[ci]); }
    if (f.val && f.val !== NA_VAL && !vals.has(f.val)) f.val = "";
    $("lfVal").innerHTML = opt("", `${f.col}：すべて`, f.val) + [...vals].map((v) => opt(v, v === "" ? "（未入力）" : v, f.val)).join("") + (hasNa ? opt(NA_VAL, "NA", f.val) : "");
  }
  $("lfState").value = f.state;
  for (const [id, v] of [["lfDs", f.ds], ["lfItem", f.item], ["lfCol", f.col], ["lfVal", f.val], ["lfState", f.state]]) $(id).classList.toggle("on", !!v);
  const active = !!(f.ds || f.item || (f.col && f.val) || f.state);
  $("lfClear").hidden = !active;
  return active;
}
export function renderLong() {
  const { j } = view, iv = j.header.indexOf(VALUE_COL);
  const active = renderLongFilter();
  const ks = active ? filterLong(j, work.datasets, ui.lf) : null, total = ks ? ks.length : j.rows.length;
  const head = active ? `${fmt(j.rows.length)} 行のうち ${fmt(total)} 行` : `${fmt(total)} 行`;
  $("longInfo").textContent = total > LONG_PREVIEW ? `${head}（先頭 ${fmt(LONG_PREVIEW)} 行を表示）` : head;
  const shown = (ks || j.rows.map((_, k) => k)).slice(0, LONG_PREVIEW);
  $("btnCsv").disabled = $("btnCopy").disabled = !j.rows.length;
  const fixed = new Set([0, 1, j.header.length - 4, j.header.length - 3, j.header.length - 2, j.header.length - 1]);
  $("tLong").innerHTML = `<thead><tr>${j.header.map((h, i) => `<th class="${fixed.has(i) ? "fixed" : ""}">${esc(h)}</th>`).join("")}</tr></thead><tbody>` +
    (shown.length ? shown.map((k) => `<tr>${j.rows[k].map((v, i) => {
      if (i === 0) return `<td class="dscell" style="--c:${dsColor(j.rowDs[k])}">${esc(v)}</td>`;
      if (v === null) return `<td class="na">${i === iv ? "NA" : ""}</td>`;
      return `<td class="${i === iv && /^[-+]?[\d.]+(e[-+]?\d+)?$/i.test(v) ? "num" : ""}">${esc(v)}</td>`;
    }).join("")}</tr>`).join("") : `<tr><td colspan="${j.header.length}" class="none" style="padding:14px;text-align:center">${j.rows.length ? "絞り込みに合う行がありません" : "データセットがありません"}</td></tr>`) + "</tbody>";
  requestAnimationFrame(fitLongScroll);
}
export function setupViews() {
  $("longFilter").addEventListener("change", (e) => {
    const key = { lfDs: "ds", lfItem: "item", lfCol: "col", lfVal: "val", lfState: "state" }[e.target.id];
    if (!key) return;
    ui.lf[key] = e.target.value;
    if (key === "col") ui.lf.val = "";
    renderLong();
  });
  $("lfClear").addEventListener("click", () => { ui.lf = { ds: "", item: "", col: "", val: "", state: "" }; renderLong(); });
  window.addEventListener("resize", fitLongScroll);
}
/* 縦持ちの表の左右のスクロールは、表が枠より本当に広いときだけ出す。
 * 枠の幅は表に合わせて決まるが、画面の拡大率によっては 1px 未満の端数で表がはみ出し、要らないスクロールバーが出るため */
export function fitLongScroll() {
  const w = document.querySelector(".longwrap");
  if (!w || $("v-long").hidden) return;
  w.style.overflowX = "auto";
  w.style.overflowX = $("tLong").getBoundingClientRect().width - w.clientWidth > 1 ? "auto" : "hidden";
}
