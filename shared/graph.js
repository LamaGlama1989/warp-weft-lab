/*
 * グラフの画面（Graphic Walker）。Warp Lab と Weft Lab で共通の部品。見た目は stats.css（.gw-*）。
 * 縦持ちデータ（集計と同じ材料。多重ヘッダの構造は見ない）を Graphic Walker に渡して、列のドラッグでグラフを作れるようにする。渡す形は2つ
 *   long : 保存形式のまま（1つの値が1行）。項目で絞り込むか、項目を行・色に置いて使う
 *   wide : 項目ごとの列（行 × 条件の値の組み合わせが1行）。散布図など、項目どうしを比べるとき
 * 列の fid は縦持ちデータの列の名前から作る（c_ 分類の列・i_ 項目と単位。「:」などの記号は Graphic Walker が受け付けないので、
 * 英数字以外は文字コードにする）。名前を変えると、その列を使っていたグラフは開くときに外れる。
 * 作ったグラフは形ごとに設定（gs）に残す。今のデータにない列を使うグラフは、開くときに外す。
 * 本体は同梱したもの（GW_URL。shared/vendor/graphic-walker/）を、初めてこの画面を開いたときに読み込む（外の CDN は読まない）。
 * グラフを HTML で保存したファイルは、アプリの外で開くので、CDN（GW_EXPORT_URL。同じ版）から読む（インターネットへの接続が要る）。
 * 「HTML で保存」は、作ったグラフとデータを1つの HTML ファイルにする（開くときも CDN から読み込む）
 *
 * 使い方：createGraph(host) で画面に結び付ける。host が渡すもの
 *   getLong()  ：縦持ちデータ { columns: [{ name, role? }], rows }
 *   gs         ：グラフの設定（newGraphSettings の形：渡す形と、形ごとに作ったグラフ）。この部品が書き換える
 *   els        ：{ shape（形の切り替え）, note, status, exportBtn, mount }
 *   isActive() ：グラフの画面を出しているか。onChange()：設定が変わったとき（保存する）
 *   title()・fileBase()・download(name, content, type)・toast(msg)・generator（保存した HTML に書くアプリの名前）
 *   emptyText  ：値がないときの案内
 */
import { esc } from "./ui/dom.js";
import { isEmpty, isNA, isNumeric, itemLabel, ROWNO, ITEM_COL, VALUE_COL, UNIT_COL, TYPE_CODE } from "./long.js";
import { statSource } from "./stats.js";

// esm.sh から ES モジュールとして読み込む。React 19 には script タグで読める版（UMD）がないため。
// deps で React などの版をそろえる（そろえないと React が2つ読み込まれて描画が止まる。jsDelivr の +esm ではそうなった）。
// 版は固定する（新しい版でグラフの定義の形が変わると、保存したグラフが読めなくなることがあるため）。上げるときは、保存したグラフが開けるか確かめる
export const GW_URL = new URL("./vendor/graphic-walker/graphic-walker.mjs", import.meta.url).href;
export const GW_EXPORT_URL = "https://esm.sh/@kanaries/graphic-walker@0.6.0?deps=react@19.3.1,react-dom@19.3.1,styled-components@6.6.0";
export const GW_SHAPES = ["long", "wide"];
export const newGraphSettings = () => ({ shape: "wide", charts: { long: null, wide: null } });
// 保存した設定を読む
export function readGraphSettings(pg, gs = newGraphSettings()) {
  if (!pg || typeof pg !== "object") return gs;
  if (GW_SHAPES.includes(pg.shape)) gs.shape = pg.shape;
  for (const k of GW_SHAPES) if (Array.isArray(pg.charts?.[k])) gs.charts[k] = pg.charts[k];
  return gs;
}
const pad2 = (n) => String(n).padStart(2, "0");
const isDateType = (t) => t === "date" || t === "datetime";
// 英数字以外の文字は、文字コードに置き換える（読み込んだファイルの id に記号があっても困らないように）
export const gwFid = (p, id) => p + "_" + String(id).replace(/[^A-Za-z0-9]/g, (c) => "_" + c.codePointAt(0).toString(16) + "_");
const gwSemantic = (t) => t === "number" ? "quantitative" : isDateType(t) ? "temporal" : "nominal";
// 欠測（NA）は、数値・日付では値なし、文字では「NA」という値にする（件数を数えられるように）
function gwValue(t, v) {
  if (isEmpty(v)) return null;
  if (isNA(v)) return t === "number" || isDateType(t) ? null : "NA";
  if (t === "number") return isNumeric(v) ? +v : null;
  return String(v);
}
// 型の名前（縦持ちデータの「型」の列）→ 入力の種類
const typeCode = (name) => TYPE_CODE[name] || "text";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;
// 縦持ちデータ（集計と同じ材料）を Graphic Walker に渡す形にする。多重ヘッダの構造は見ない
export function gwData(ld, shape) {
  const src = statSource(ld), data = [];
  const dim = (fid, name, sem) => ({ fid, name, semanticType: sem, analyticType: "dimension" });
  // 分類の列の種類：日付なら日時、行ごとに同じ値の列（行属性）で、すべて数なら数量、ほかは分類
  const semOf = (c) => !c.order.length ? "nominal" : c.order.every((v) => ISO_DATE.test(v)) ? "temporal"
    : c.kind === "attr" && c.order.every(isNumeric) ? "quantitative" : "nominal";
  const clsF = src.cols.map((c) => ({ c, f: dim(gwFid("c", c.key), c.name, semOf(c)) }));
  const clsVal = (c, f, r) => { const v = r.vals[c.key]; return isEmpty(v) ? null : f.semanticType === "quantitative" ? +v : v; };
  const rowF = { fid: "row", name: ROWNO, semanticType: "ordinal", analyticType: "dimension" };
  const base = (r) => { const rec = { row: r.ri + 1 }; for (const { c, f } of clsF) rec[f.fid] = clsVal(c, f, r); return rec; };
  if (shape === "long") {
    const hasText = src.items.some((it) => typeCode(it.type) !== "number"), hasUnit = src.items.some((it) => it.unit);
    const fields = [rowF, ...clsF.map((x) => x.f), dim("item", ITEM_COL, "nominal"),
      // Graphic Walker も「値」という列を自分で足すので、名前を分けておく
      { fid: "value", name: VALUE_COL + "（数値）", semanticType: "quantitative", analyticType: "measure" },
      ...(hasText ? [dim("text", VALUE_COL + "（文字）", "nominal")] : []), ...(hasUnit ? [dim("unit", UNIT_COL, "nominal")] : [])];
    for (const r of src.all) {
      if (isEmpty(r.v)) continue;
      const t = typeCode(r.item.type), rec = base(r);
      rec.item = r.item.name;
      rec.value = t === "number" ? gwValue(t, r.v) : null;
      if (hasText) rec.text = t === "number" ? null : gwValue(t, r.v);
      if (hasUnit) rec.unit = r.item.unit || null;
      data.push(rec);
    }
    return gwFill(fields, data);
  }
  // 項目ごとの列：同じ行で、条件（行の中で値が変わる列）の値が同じ値どうしを1行にまとめる。項目に掛かっていない条件は空欄のまま
  const conds = src.cols.filter((c) => c.kind === "cond");
  const fields = [rowF, ...clsF.map((x) => x.f), ...src.items.map((it) => {
    const t = typeCode(it.type);
    return { fid: gwFid("i", it.id), name: itemLabel(it), semanticType: gwSemantic(t), analyticType: t === "number" ? "measure" : "dimension" };
  })];
  const recs = new Map();
  for (const r of src.all) {
    if (isEmpty(r.v)) continue;
    const k = [r.rk, ...conds.map((c) => r.vals[c.key])].join("\u0001"); // 同じ行（データセット＋行番号）
    let rec = recs.get(k);
    if (!rec) recs.set(k, rec = base(r));
    rec[gwFid("i", r.item.id)] = gwValue(typeCode(r.item.type), r.v);
  }
  data.push(...recs.values());
  return gwFill(fields, data);
}
// どのレコードにも全部の列を持たせる（ない列があると Graphic Walker の計算が止まる）
function gwFill(fields, data) {
  const blank = Object.fromEntries(fields.map((f) => [f.fid, null]));
  return { fields, data: data.map((r) => ({ ...blank, ...r })) };
}
// グラフの定義の中で使っている列（fid）。Graphic Walker が自分で作る列（gw_ で始まる）は除く
function gwFids(o, out = new Set()) {
  if (Array.isArray(o)) o.forEach((x) => gwFids(x, out));
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) {
    if (k === "fid" && typeof v === "string" && !v.startsWith("gw_")) out.add(v); else gwFids(v, out);
  }
  return out;
}
// グラフの定義は列の名前も持っているので、今の名前に直す（表で名前を変えたとき）
function gwRename(o, names) {
  if (Array.isArray(o)) o.forEach((x) => gwRename(x, names));
  else if (o && typeof o === "object") {
    if (typeof o.fid === "string" && names.has(o.fid) && typeof o.name === "string") o.name = names.get(o.fid);
    Object.values(o).forEach((v) => gwRename(v, names));
  }
  return o;
}
export const gwUsable = (charts, fields) => {
  if (!Array.isArray(charts)) return null;
  const names = new Map(fields.map((f) => [f.fid, f.name]));
  const ok = charts.filter((c) => c && typeof c === "object" && [...gwFids(c.encodings)].every((fid) => names.has(fid)));
  return ok.length ? gwRename(JSON.parse(JSON.stringify(ok)), names) : null;
};

/* 本体（Graphic Walker）の読み込みは、アプリの中で1回だけ */
const lib = { m: null, loading: null, failed: false };
function gwLoad() {
  if (lib.m) return Promise.resolve();
  if (lib.loading) return lib.loading;
  // 本体はビルドツールの環境を前提に process.env を見るところがあるので、ブラウザでも困らないように用意する
  window.process = window.process || { env: { NODE_ENV: "production" } };
  lib.loading = import(GW_URL).then((m) => {
    if (typeof m.embedGraphicWalker !== "function") throw new Error("embedGraphicWalker が見つかりません");
    lib.m = m;
  }).catch((e) => { console.error(e); lib.loading = null; lib.failed = true; throw e; });
  return lib.loading;
}
// ホーム画面の設定で選んだテーマ（<html data-theme>。shared/theme.js が当てる）があればそれ、なければ OS の設定
const gwDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };

/* 画面に結び付ける。render() で描き直す（グラフの画面を出しているときに、host が呼ぶ）。keep() で作りかけのグラフを設定に写す */
export function createGraph(host) {
  const gs = host.gs, els = host.els, store = { current: null };
  let mounted = null;
  // 今の画面のグラフを設定に写す（形を切り替える・画面を離れる・保存するとき）
  function keep() {
    const s = store.current;
    if (!s || !mounted) return;
    try { gs.charts[mounted.shape] = JSON.parse(JSON.stringify(s.vizList)); } catch {}
  }
  function msg(text, retry) {
    const m = document.createElement("div");
    m.className = "gw-msg";
    m.textContent = text;
    if (retry) {
      const b = document.createElement("button");
      b.className = "small"; b.textContent = "もう一度読み込む";
      b.addEventListener("click", () => { lib.failed = false; render(); });
      m.appendChild(b);
    }
    keep(); // 値がなくなって消すときも、作ったグラフは残しておく
    els.mount.replaceChildren(m);
    mounted = null;
    store.current = null;
  }
  function render() {
    els.shape.querySelectorAll("button[data-gwshape]").forEach((b) => b.classList.toggle("on", b.dataset.gwshape === gs.shape));
    els.note.textContent = gs.shape === "long"
      ? "1つの値が1行。項目で絞り込むか、項目を行や色に置いて使います"
      : "縦持ちデータを、項目ごとに列を分けた形に組み替えて渡しています（散布図などに）";
    const { fields, data } = gwData(host.getLong(), gs.shape);
    els.status.textContent = `${data.length} ${gs.shape === "long" ? "レコード" : "行"} × ${fields.length} 列`; // 縦持ちの1行はレコード
    if (!data.length) { msg(host.emptyText); return; }
    const dark = gwDark();
    // 中身・形・色の設定が前と同じなら、作りかけのグラフをそのまま残す
    const sig = JSON.stringify([gs.shape, dark, fields, data]);
    if (mounted?.sig === sig) return;
    keep();
    if (!lib.m) {
      if (lib.failed) { msg("グラフの部品を読み込めませんでした。インターネットにつながっているか確かめてください", true); return; }
      msg("グラフの部品を読み込んでいます…");
      gwLoad().then(render, () => render());
      return;
    }
    // Graphic Walker は外から片付ける手段がないので、入れ物ごと作り直す
    const box = document.createElement("div");
    els.mount.replaceChildren(box);
    store.current = null;
    mounted = { sig, shape: gs.shape };
    lib.m.embedGraphicWalker(box, {
      data, fields, chart: gwUsable(gs.charts[gs.shape], fields) || undefined,
      appearance: dark ? "dark" : "light", i18nLang: "ja-JP", storeRef: store, style: { width: "100%", height: "100%" },
    });
  }
  // 別のデータに入れ替えたとき：作りかけのグラフは前のデータのものなので、写さずに外す
  function forget() { mounted = null; store.current = null; els.mount.replaceChildren(); }
  els.exportBtn.addEventListener("click", () => {
    if (!mounted) { host.toast("グラフの部品を読み込んでから保存してください"); return; }
    keep();
    const charts = (gs.charts[gs.shape] || []).filter(gwFilled);
    if (!charts.length) { host.toast("保存するグラフがありません。列をドラッグしてグラフを作ってから保存してください"); return; }
    const { fields, data } = gwData(host.getLong(), gs.shape);
    const html = gwExportHtml({ title: host.title() || "グラフ", charts, fields, data, shapeName: gs.shape === "long" ? "縦持ち" : "項目ごとの列", generator: host.generator });
    const now = new Date(), stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}`;
    host.download(`${host.fileBase()}_graph_${stamp}.html`, html, "text/html;charset=utf-8");
    host.toast(`${charts.length} 個のグラフを HTML で保存しました`);
  });
  els.shape.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-gwshape]");
    if (!b || b.dataset.gwshape === gs.shape) return;
    keep();
    gs.shape = b.dataset.gwshape;
    render();
    host.onChange();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (host.isActive()) render(); });
  document.addEventListener("labtheme", () => { if (host.isActive()) render(); });
  // タブを閉じる・隠すときに、作ったグラフを残す
  addEventListener("pagehide", () => { if (mounted) { keep(); host.onChange(); } });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && mounted) { keep(); host.onChange(); } });
  return { render, keep, forget, get mounted() { return mounted; } };
}

/* ---- HTML で保存 ---- */
const GW_EXPORT_LABELS = {
  toDark: "ダークモードに切り替え", toLight: "ライトモードに切り替え", views: "表示の切り替え",
  renderError: "描画できませんでした。", loadError: "グラフの部品を読み込めませんでした。インターネットにつながっているか確かめてください。",
  chart: "グラフ", data: "データ", filter: "フィルター", filterFields: "フィルターする列", clearFilters: "すべて解除", noFilterable: "フィルターできる列がありません",
};
const GW_EXPORT_CSS = [
  ':root { color-scheme: light; --font-sans: "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Hiragino Sans", "Yu Gothic UI", "Noto Sans JP", Meiryo, sans-serif;',
  '  --bg-page: #f1f2f4; --bg-surface: #ffffff; --bg-hover: #f0f1f3; --fg: #1c2024; --fg-sub: #60646c; --fg-muted: #9a9ca5; --border: #e2e3e7;',
  '  --accent: #3e63dd; --accent-fg: #ffffff; --accent-ring: #c1d0ff; --shadow-lg: 0 10px 32px rgba(16, 24, 40, .18); }',
  ':root[data-theme="dark"] { color-scheme: dark; --bg-page: #0f1012; --bg-surface: #18191b; --bg-hover: #222326; --fg: #edeef0; --fg-sub: #a8abb3;',
  '  --fg-muted: #6c6f78; --border: #2a2c30; --accent: #5b7cf0; --accent-fg: #ffffff; --accent-ring: #34489a; --shadow-lg: 0 10px 32px rgba(0, 0, 0, .5); }',
  "#vg-tooltip-element { background: var(--bg-surface); color: var(--fg); border: 1px solid var(--border); font-size: 12px; }",
  // ここから下は以前作った GW のデモアプリの書き出しと同じレイアウト
  "* { margin: 0; padding: 0; box-sizing: border-box; }",
  "html, body { height: 100%; }",
  "body { font-family: var(--font-sans); font-size: 14px; background: var(--bg-page); color: var(--fg); display: flex; flex-direction: column; overflow: hidden; -webkit-font-smoothing: antialiased; }",
  ".header { display: flex; align-items: center; gap: 12px; padding: 10px 16px; background: var(--bg-surface); border-bottom: 1px solid var(--border); flex-shrink: 0; min-height: 52px; }",
  ".header-text { flex: 1; min-width: 0; }",
  ".title { font-size: 15px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }",
  ".meta { margin-top: 2px; font-size: 12px; color: var(--fg-sub); font-variant-numeric: tabular-nums; }",
  ".icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--fg-sub); border-radius: 8px; cursor: pointer; flex-shrink: 0; }",
  ".icon-btn:hover { background: var(--bg-hover); color: var(--fg); }",
  ".icon-btn svg { width: 16px; height: 16px; }",
  ":root[data-theme='dark'] .icon-moon, :root:not([data-theme='dark']) .icon-sun { display: none; }",
  "button:focus-visible, summary:focus-visible, input:focus-visible { outline: 2px solid var(--accent-ring); outline-offset: 1px; }",
  ".tabs { display: flex; gap: 2px; padding: 0 12px; background: var(--bg-surface); border-bottom: 1px solid var(--border); overflow-x: auto; overflow-y: hidden; flex-shrink: 0; scrollbar-width: thin; }",
  ".tab-btn { position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 10px 12px; border: 0; background: none; color: var(--fg-sub); font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }",
  ".tab-btn svg { width: 14px; height: 14px; }",
  ".tab-btn:hover { color: var(--fg); }",
  '.tab-btn[aria-selected="true"] { color: var(--fg); font-weight: 600; }',
  '.tab-btn[aria-selected="true"]::after { content: ""; position: absolute; left: 8px; right: 8px; bottom: 0; height: 2px; border-radius: 2px; background: var(--accent); }',
  ".tab-sep { width: 1px; margin: 10px 6px; background: var(--border); flex-shrink: 0; }",
  ".panes { flex: 1; min-height: 0; position: relative; padding: 12px; }",
  ".tab-pane { position: absolute; inset: 12px; display: flex; flex-direction: column; overflow: hidden; background: var(--bg-surface); border: 1px solid var(--border); border-radius: 12px; }",
  ".tab-pane[hidden] { display: none; }",
  ".pane-toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid var(--border); flex-shrink: 0; }",
  ".pane-body { flex: 1; min-height: 0; position: relative; }",
  ".mount { position: absolute; inset: 0; overflow: hidden; }",
  ".data-pane .mount { overflow: auto; }",
  ".filter-menu { position: relative; }",
  ".filter-menu > summary { list-style: none; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-surface); color: var(--fg-sub); font-size: 13px; cursor: pointer; user-select: none; }",
  ".filter-menu > summary::-webkit-details-marker { display: none; }",
  ".filter-menu > summary:hover, .filter-menu[open] > summary { background: var(--bg-hover); color: var(--fg); }",
  ".filter-menu > summary svg { width: 14px; height: 14px; }",
  ".badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: var(--accent-fg); font-size: 11px; font-weight: 600; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums; }",
  ".badge[hidden] { display: none; }",
  ".filter-popover { position: absolute; top: calc(100% + 6px); left: 0; z-index: 20; width: 260px; max-height: min(420px, 60vh); display: flex; flex-direction: column; background: var(--bg-surface); border: 1px solid var(--border); border-radius: 10px; box-shadow: var(--shadow-lg); }",
  ".filter-popover-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-bottom: 1px solid var(--border); font-size: 12px; font-weight: 600; color: var(--fg-sub); }",
  ".link-btn { border: 0; background: none; color: var(--accent); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }",
  ".link-btn:disabled { color: var(--fg-muted); cursor: default; }",
  ".filter-list { overflow: auto; padding: 4px; }",
  ".filter-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; font-size: 13px; cursor: pointer; }",
  ".filter-item:hover { background: var(--bg-hover); }",
  ".filter-item input { accent-color: var(--accent); width: 14px; height: 14px; }",
  ".filter-item-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
  ".filter-item-type { font-size: 11px; color: var(--fg-muted); }",
  ".message { padding: 24px; color: var(--fg-sub); }",
].join("\n");
const GW_ICONS = {
  sun: '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
  moon: '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/></svg>',
  filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>',
};
// script 要素の中に入れる文字：JSON と関数の文字に閉じタグ（< / script）が入っていても、タグが途中で閉じないようにする。
// このファイル自体も script 要素の中なので、下の HTML の閉じタグは <\/script> と書く
// JSON の中の行区切り文字（U+2028・U+2029）も、文字コードで書く
const GW_LINESEP = new RegExp("[" + String.fromCharCode(0x2028, 0x2029) + "]", "g");
export const gwJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(GW_LINESEP, (c) => "\\u" + c.charCodeAt(0).toString(16));
const gwInline = (js) => js.replace(/<\/script/gi, "<\\/script");
// 何かの列を置いたグラフ（作っただけで空のグラフは書き出さない）
export const gwFilled = (c) => Object.entries(c?.encodings || {}).some(([k, v]) => k !== "dimensions" && k !== "measures" && Array.isArray(v) && v.length);
export function gwExportHtml({ title, charts, fields, data, shapeName, now = new Date(), generator = "Warp Lab" }) {
  const L = GW_EXPORT_LABELS, dataIdx = charts.length;
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const meta = `${data.length.toLocaleString("ja-JP")} 行 · ${fields.length} 列（${shapeName}） · ${date} に保存`;
  const tab = (i, label, icon = "") => `<button class="tab-btn" type="button" role="tab" id="tab-${i}" aria-controls="pane-${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${icon}<span>${esc(label)}</span></button>`;
  const pane = (i, cls, toolbar) => `<section class="tab-pane ${cls}" id="pane-${i}" role="tabpanel" aria-labelledby="tab-${i}"${i === 0 ? "" : " hidden"}>` +
    (toolbar ? '<div class="pane-toolbar"></div>' : "") + '<div class="pane-body"><div class="mount"></div></div></section>';
  const tabs = charts.map((c, i) => tab(i, c.name || `${L.chart} ${i + 1}`)).join("") + '<span class="tab-sep" aria-hidden="true"></span>' + tab(dataIdx, L.data, GW_ICONS.table);
  const panes = charts.map((_, i) => pane(i, "chart-pane", true)).join("") + pane(dataIdx, "data-pane", false);
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${esc(generator)}">
<title>${esc(title)}</title>
<script>document.documentElement.setAttribute("data-theme", matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");<\/script>
<style>
${GW_EXPORT_CSS}
</style>
</head>
<body>
  <header class="header">
    <div class="header-text"><h1 class="title">${esc(title)}</h1><p class="meta">${esc(meta)}</p></div>
    <button class="icon-btn" id="theme-toggle" type="button">${GW_ICONS.sun}${GW_ICONS.moon}</button>
  </header>
  <nav class="tabs" role="tablist" aria-label="${esc(L.views)}">${tabs}</nav>
  <main class="panes">${panes}</main>
  <noscript><p class="message">このページを見るには JavaScript を有効にしてください。</p></noscript>
<script>
window.process = window.process || { env: { NODE_ENV: "production" } };
var rawData = ${gwJson(data)};
var charts = ${gwJson(charts)};
var fields = ${gwJson(fields)};
var labels = ${gwJson(L)};
var i18nLang = "ja-JP";
var filterIcon = ${gwJson(GW_ICONS.filter)};
<\/script>
<script type="module">
try { window.GraphicWalker = await import(${gwJson(GW_EXPORT_URL)}); }
catch (e) {
  console.error(e);
  document.querySelector(".panes").innerHTML = '<p class="message">' + labels.loadError + '</p>';
  throw e;
}
(${gwInline(gwPageMain.toString())})();
<\/script>
</body>
</html>
`;
}
// 保存した HTML の中で動くスクリプト。toString() で埋め込むので、このファイルの変数は使えない
// （rawData・charts・fields・labels・i18nLang・filterIcon・GraphicWalker は、保存した HTML の側で用意する）。
// 以前作った GW のデモアプリの書き出しをそのまま使っている。以下はその説明：
// - GWのlayout.size.mode="full"はコンテナ幅には追従するが、Shadow DOM内のラッパーが
//   内容の高さで縮むため縦に伸びない。fixedにするとリサイズ用の枠とハンドルが表示されて
//   しまうので、fullのままShadow DOMへ高さを伸ばすCSSを注入する(encodings/configは変更しない)。
//   以降のウィンドウリサイズはGW内部のResizeObserverが追従する。
// - 閲覧用途なので、GW標準のインタラクション(ホイールズーム/ドラッグ移動/ダブルクリックで
//   リセット、PNG/SVG保存メニュー)をチャートの設定に関わらず有効にする。
// - フィルターはGW Rendererの標準UI(encodings.filtersに置いた項目がスライダー等で表示される)を
//   使い、閲覧者が項目を追加/削除できるようにする。再描画時にフィルターの操作値を失わないよう、
//   storeRef経由で現在の状態を取り出してから描画し直す。
// - データタブはGW標準のTableWalker(並べ替え/列フィルター/分布表示)で全行を表示する。
// - 描画はタブ表示時に遅延実行し、テーマが変わっていないペインは再描画しない。
// - テーマは OS の設定に合わせ、右上のボタンで切り替えられる。
function gwPageMain() {
  var FILL_HEIGHT_CSS = '.App{height:100%}.App>.flex-col{height:100%}.App>.flex-col>div:last-child{flex:1;min-height:0}';
  // TableWalkerは表のスクロール領域に固定のmax-height(600px)を持つため解除してペイン全体を使う。
  // 枠線はペイン側で描くので二重にならないよう外す。
  var TABLE_FILL_CSS = '.App .flex-1.overflow-auto{max-height:none!important}.App>div>.rounded-lg.border{border:0;border-radius:0}';
  var MAX_CHOICES = 200; // これを超えるカテゴリ数の項目は一覧選択ではなく正規表現検索にする
  var TABLE_PAGE_SIZE = 50;

  var root = document.documentElement;
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab-btn'));
  var panes = tabs.map(function (t) {
    return document.getElementById(t.getAttribute('aria-controls'));
  });
  var themeBtn = document.getElementById('theme-toggle');
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var userTheme = null;
  var activeIdx = 0;
  var renderedThemes = {};
  var storeRefs = charts.map(function () {
    return { current: null };
  });
  var filterMenus = [];

  function currentTheme() {
    if (userTheme) return userTheme;
    return darkQuery && darkQuery.matches ? 'dark' : 'light';
  }

  function applyTheme() {
    var theme = currentTheme();
    root.setAttribute('data-theme', theme);
    var label = theme === 'dark' ? labels.toLight : labels.toDark;
    themeBtn.setAttribute('aria-label', label);
    themeBtn.title = label;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function showError(mount) {
    mount.innerHTML = '';
    mount.appendChild(el('p', 'message', labels.renderError));
  }

  // Shadow DOMはReactの描画後に作られるため、出現を待ってからスタイルを差し込む
  function injectShadowStyle(mount, css, triesLeft) {
    if (!mount.isConnected) return;
    var host = null;
    var all = mount.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      if (all[i].shadowRoot) {
        host = all[i];
        break;
      }
    }
    if (!host) {
      if (triesLeft > 0) {
        requestAnimationFrame(function () {
          injectShadowStyle(mount, css, triesLeft - 1);
        });
      }
      return;
    }
    var style = document.createElement('style');
    style.textContent = css;
    host.shadowRoot.appendChild(style);
  }

  function freshMount(pane) {
    var mount = pane.querySelector('.mount');
    mount.innerHTML = '';
    var inner = el('div');
    inner.style.width = '100%';
    inner.style.height = '100%';
    mount.appendChild(inner);
    return inner;
  }

  // ---- フィルター ----

  function chartFilters(idx) {
    return (charts[idx].encodings && charts[idx].encodings.filters) || [];
  }

  // 閲覧者がスライダー等で変更した値はGW内部のstoreにしか無いため、再描画前に取り込む
  function syncChartFromStore(idx) {
    var store = storeRefs[idx].current;
    if (!store || !store.vizList || !store.vizList[0]) return;
    try {
      charts[idx] = JSON.parse(JSON.stringify(store.vizList[0]));
    } catch (e) {
      // 取り込めなければ直前の状態のまま描画する
    }
  }

  // 追加直後はデータ全体の範囲/全カテゴリを残す条件にし、閲覧者がそこから狭めていく。
  // ※GWのrange条件は欠損値(null)を含まないため、数値項目は追加した時点で欠損行が除外される。
  function defaultRule(field) {
    var fid = field.fid;
    var min = Infinity;
    var max = -Infinity;
    var seen = Object.create(null);
    var distinct = 0;
    for (var i = 0; i < rawData.length; i++) {
      var v = rawData[i][fid];
      if (v === null || v === undefined || v === '') continue;
      if (field.semanticType === 'quantitative' || field.semanticType === 'temporal') {
        var n = field.semanticType === 'temporal' ? new Date(v).getTime() : Number(v);
        if (!isFinite(n)) continue;
        if (n < min) min = n;
        if (n > max) max = n;
      } else if (!seen[v]) {
        seen[v] = true;
        distinct++;
      }
    }
    if (field.semanticType === 'quantitative') return min <= max ? { type: 'range', value: [min, max] } : null;
    if (field.semanticType === 'temporal') return min <= max ? { type: 'temporal range', value: [min, max] } : null;
    if (distinct === 0) return null;
    if (distinct > MAX_CHOICES) return { type: 'regexp', value: '', caseSensitive: false };
    return { type: 'not in', value: [] };
  }

  function setFilters(idx, nextFilters) {
    syncChartFromStore(idx);
    var chart = charts[idx];
    charts[idx] = Object.assign({}, chart, {
      encodings: Object.assign({}, chart.encodings, { filters: nextFilters(chartFilters(idx)) }),
    });
    storeRefs[idx] = { current: null };
    renderedThemes[idx] = null;
    renderChart(idx);
    updateFilterMenu(idx);
  }

  function toggleFilter(idx, field, enabled) {
    setFilters(idx, function (filters) {
      var rest = filters.filter(function (f) {
        return f.fid !== field.fid;
      });
      if (!enabled) return rest;
      var rule = defaultRule(field);
      if (!rule) return rest;
      return rest.concat([
        {
          dragId: 'gw_export_filter_' + field.fid,
          fid: field.fid,
          name: field.name || field.fid,
          analyticType: field.analyticType,
          semanticType: field.semanticType,
          rule: rule,
        },
      ]);
    });
  }

  function updateFilterMenu(idx) {
    var menu = filterMenus[idx];
    if (!menu) return;
    var active = {};
    chartFilters(idx).forEach(function (f) {
      active[f.fid] = true;
    });
    var count = 0;
    menu.inputs.forEach(function (input) {
      input.checked = !!active[input.value];
      if (input.checked) count++;
    });
    menu.badge.textContent = String(count);
    menu.badge.hidden = count === 0;
    menu.clearBtn.disabled = count === 0;
  }

  function buildFilterMenu(idx, toolbar) {
    var details = el('details', 'filter-menu');
    var summary = el('summary');
    summary.innerHTML = filterIcon;
    summary.appendChild(el('span', '', labels.filter));
    var badge = el('span', 'badge');
    summary.appendChild(badge);
    details.appendChild(summary);

    var popover = el('div', 'filter-popover');
    popover.setAttribute('role', 'group');
    popover.setAttribute('aria-label', labels.filterFields);
    var head = el('div', 'filter-popover-head');
    head.appendChild(el('span', '', labels.filterFields));
    var clearBtn = el('button', 'link-btn', labels.clearFilters);
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', function () {
      setFilters(idx, function () {
        return [];
      });
    });
    head.appendChild(clearBtn);
    popover.appendChild(head);

    var list = el('div', 'filter-list');
    var inputs = [];
    fields.forEach(function (field) {
      var item = el('label', 'filter-item');
      var input = el('input');
      input.type = 'checkbox';
      input.value = field.fid;
      input.addEventListener('change', function () {
        toggleFilter(idx, field, input.checked);
      });
      inputs.push(input);
      item.appendChild(input);
      item.appendChild(el('span', 'filter-item-name', field.name || field.fid));
      item.appendChild(el('span', 'filter-item-type', field.semanticType || ''));
      list.appendChild(item);
    });
    if (fields.length === 0) list.appendChild(el('p', 'message', labels.noFilterable));
    popover.appendChild(list);
    details.appendChild(popover);
    toolbar.appendChild(details);

    filterMenus[idx] = { details: details, inputs: inputs, badge: badge, clearBtn: clearBtn };
    updateFilterMenu(idx);
  }

  function closeFilterMenus(except) {
    filterMenus.forEach(function (m) {
      if (m && m.details !== except) m.details.open = false;
    });
  }

  document.addEventListener('click', function (e) {
    var inside = null;
    filterMenus.forEach(function (m) {
      if (m && m.details.contains(e.target)) inside = m.details;
    });
    closeFilterMenus(inside);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    filterMenus.forEach(function (m) {
      if (m && m.details.open) {
        m.details.open = false;
        m.details.querySelector('summary').focus();
      }
    });
  });

  // ---- 描画 ----

  function renderChart(idx) {
    var theme = currentTheme();
    if (renderedThemes[idx] === theme) return;
    syncChartFromStore(idx);
    renderedThemes[idx] = theme;
    var chart = charts[idx];
    var viewChart = Object.assign({}, chart, {
      layout: Object.assign({}, chart.layout, {
        size: Object.assign({}, chart.layout && chart.layout.size, { mode: 'full' }),
        showActions: true,
        interactiveScale: true,
      }),
    });
    var mount = freshMount(panes[idx]);
    storeRefs[idx] = { current: null };
    try {
      GraphicWalker.embedGraphicRenderer(mount, {
        style: { width: '100%', height: '100%' },
        data: rawData,
        fields: fields,
        chart: [viewChart],
        appearance: theme,
        i18nLang: i18nLang,
        storeRef: storeRefs[idx],
      });
      injectShadowStyle(mount, FILL_HEIGHT_CSS, 120);
    } catch (e) {
      console.error(e);
      renderedThemes[idx] = null;
      showError(mount);
    }
  }

  function renderTable(idx) {
    var theme = currentTheme();
    if (renderedThemes[idx] === theme) return;
    renderedThemes[idx] = theme;
    var mount = freshMount(panes[idx]);
    try {
      GraphicWalker.embedTableWalker(mount, {
        style: { width: '100%', height: '100%' },
        data: rawData,
        fields: fields,
        appearance: theme,
        i18nLang: i18nLang,
        pageSize: TABLE_PAGE_SIZE,
      });
      injectShadowStyle(mount, TABLE_FILL_CSS, 120);
    } catch (e) {
      console.error(e);
      renderedThemes[idx] = null;
      showError(mount);
    }
  }

  function renderPane(idx) {
    if (idx < charts.length) renderChart(idx);
    else renderTable(idx);
  }

  function selectTab(idx, focus) {
    activeIdx = idx;
    closeFilterMenus(null);
    tabs.forEach(function (t, i) {
      var selected = i === idx;
      t.setAttribute('aria-selected', selected ? 'true' : 'false');
      t.tabIndex = selected ? 0 : -1;
    });
    panes.forEach(function (p, i) {
      p.hidden = i !== idx;
    });
    if (focus && tabs[idx]) tabs[idx].focus();
    renderPane(idx);
  }

  tabs.forEach(function (tab, i) {
    tab.addEventListener('click', function () {
      selectTab(i, false);
    });
    tab.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = tabs.length - 1;
      if (next === null) return;
      e.preventDefault();
      selectTab(next, true);
    });
  });

  themeBtn.addEventListener('click', function () {
    userTheme = currentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme();
    renderPane(activeIdx);
  });

  if (darkQuery) {
    var onSystemThemeChange = function () {
      if (userTheme) return;
      applyTheme();
      renderPane(activeIdx);
    };
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSystemThemeChange);
    else if (darkQuery.addListener) darkQuery.addListener(onSystemThemeChange);
  }

  charts.forEach(function (_, i) {
    buildFilterMenu(i, panes[i].querySelector('.pane-toolbar'));
  });

  applyTheme();
  selectTab(0, false);
}
