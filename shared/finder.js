/*
 * サーバーから開くダイアログ（VISION.md「サーバーからの取得」）。Warp Lab と Weft Lab で共通。見た目は ../shared/finder.css。
 * データの情報で検索し、合ったものの一覧から開くものを選ぶ。行を広げると、ファイルを開かずに中身（データの情報）と版の一覧が見られる。
 *
 * openFinder({ site, store, getDb, multiple, opened, onOpen }) → { dialog, ready }
 *   site    ：組織の設定（readSite の形）。プロジェクト・項目・条件の DB とタグの候補に使う
 *   store   ：保管庫の窓口（../shared/store/。search・versions・get を使う）
 *   getDb   ：DB の id → 読んだ DB（readDb の形）か null。候補の一覧に使う
 *   multiple：複数選べるか（Weft Lab）。false なら1件（Warp Lab。行のダブルクリックでも開く）
 *   opened  ：もう読み込んであるデータの id（印を付けて選べなくする）
 *   onOpen  ：選んだもの [{ row: リストの行, version: 版, obj: ファイルの中身 }] を受け取る（async でよい）。
 *             投げたら、ダイアログに理由を出して閉じない
 *   ready   ：最初の検索が終わったら解ける Promise（テスト用）
 * 検索の条件は、閉じても次に開いたときまで残す（同じ条件で続けて探すことが多いため）。選んだものは開くたびに空にする。
 */
import { emptyQuery, isEmptyQuery, localDate, versionsOf } from "./store/rows.js";
import { periodText } from "./long.js";
import { projectDb, linkDbs } from "./site.js";
import { esc } from "./ui/dom.js";

const clean = (v) => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
const fold = (v) => clean(v).toLowerCase();

const MENU_MAX = 40;

// 開くたびに入れ替わるもの（opts）と、残すもの（検索の条件）
const F = { opts: null, dlg: null, q: emptyQuery(), chips: { tags: [], items: [], conds: [], attrs: [] }, project: null,
            rows: [], picked: new Map(), vers: new Map(), open: new Set(), seq: 0, menu: { inp: null, list: [], on: -1, pick: null } };

/* ---------- 候補 ---------- */
// DB の記録のうち、名前・同義語・ID に打った文字を含むもの。前方一致を先に
function dbCands(dbs, q) {
  const k = fold(q), out = [];
  for (const db of dbs) {
    const data = F.opts.getDb(db.id);
    for (const r of data?.records || []) {
      if (!r.name) continue;
      const keys = [r.name, r.key, ...r.synonyms].map(fold);
      if (k && !keys.some((x) => x.includes(k))) continue;
      out.push({ label: r.name, mark: r.key, hint: `${db.label} ${r.key}`, first: !k || keys.some((x) => x.startsWith(k)) });
    }
  }
  return [...out.filter((c) => c.first), ...out.filter((c) => !c.first)];
}
// 打った文字が DB の名前・同義語・ID のどれかとちょうど同じなら、その記録
function dbExact(dbs, text) {
  const k = fold(text);
  for (const db of dbs) for (const r of F.opts.getDb(db.id)?.records || []) {
    if (r.name && [r.name, r.key, ...r.synonyms].some((x) => fold(x) === k)) return { label: r.name, mark: r.key };
  }
  return null;
}
/* 絞り込みの欄（チップを並べる）。cands は候補、free は打った文字から作るチップ（作れなければ理由の文字） */
const FIELDS = {
  tags:  { label: "タグ", ph: "タグ（候補か自由に）",
           cands: (q) => F.opts.site.tags.filter((t) => fold(t).includes(fold(q))).map((t) => ({ label: t, mark: t })),
           free: (t) => ({ label: t, mark: t }) },
  items: { label: "項目", ph: "項目の名前（DB の候補からも）",
           cands: (q) => dbCands(linkDbs(F.opts.site, "item"), q),
           free: (t) => dbExact(linkDbs(F.opts.site, "item"), t) || { label: t, mark: t } },
  conds: { label: "条件の値", ph: "分析方法など（候補か「条件の名前:値」）",
           cands: (q) => dbCands(linkDbs(F.opts.site, "cond"), q),
           free: (t) => {
             const db = dbExact(linkDbs(F.opts.site, "cond"), t);
             if (db) return db;
             const m = t.match(/^(.+?)\s*[:：]\s*(.+)$/);
             return m ? { label: `${m[1]}：${m[2]}`, mark: `${m[1]}:${m[2]}` } : "条件の値は、候補から選ぶか「条件の名前:値」の形で入れてください（例：時刻:朝）";
           } },
  attrs: { label: "行属性", ph: "行属性の名前（区画・品種など）", cands: () => [], free: (t) => ({ label: t, mark: t }) },
};

/* ---------- 候補の一覧（ダイアログの中に出す） ---------- */
const $f = (sel) => F.dlg.querySelector(sel);
function showMenu(inp, list, pick) {
  const m = $f(".fd-menu"), M = F.menu;
  if (!list.length) { closeMenu(); return; }
  Object.assign(M, { inp, list: list.slice(0, MENU_MAX), on: inp.value.trim() ? 0 : -1, pick });
  m.innerHTML = M.list.map((c, i) => `<div data-i="${i}" class="${i === M.on ? "on" : ""}">${esc(c.label)}${c.hint ? `<span class="hint">${esc(c.hint)}</span>` : ""}</div>`).join("");
  m.hidden = false;
  const r = inp.getBoundingClientRect();
  m.style.minWidth = r.width + "px";
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + "px";
  m.style.top = (r.bottom + m.offsetHeight + 8 <= innerHeight ? r.bottom + 2 : r.top - m.offsetHeight - 2) + "px";
}
function closeMenu() { if (F.dlg) $f(".fd-menu").hidden = true; F.menu.inp = null; }
function setOn(i) {
  const M = F.menu;
  M.on = Math.max(-1, Math.min(M.list.length - 1, i));
  [...$f(".fd-menu").children].forEach((d, j) => d.classList.toggle("on", j === M.on));
  $f(".fd-menu").children[M.on]?.scrollIntoView({ block: "nearest" });
}
function pickMenu(i) { const M = F.menu, c = M.list[i], fn = M.pick; closeMenu(); if (c && fn) fn(c); }
// 欄ごとの候補を出す（filter が空なら全部）
function openMenuFor(inp, filter) {
  if (inp.dataset.pick === "project") {
    const d = projectDb(F.opts.site);
    showMenu(inp, d ? dbCands([d], filter) : [], (c) => { setProject({ id: c.mark, name: c.label }); });
  } else {
    const key = inp.dataset.chip, have = new Set(F.chips[key].map((c) => c.mark));
    showMenu(inp, FIELDS[key].cands(filter).filter((c) => !have.has(c.mark)), (c) => { addChip(key, c); inp.value = ""; });
  }
}

/* ---------- 条件 ---------- */
function setNote(text) { const n = $f(".fd-note"); n.textContent = text || ""; n.hidden = !text; }
function addChip(key, c) {
  setNote("");
  if (!F.chips[key].some((x) => x.mark === c.mark)) F.chips[key].push(c);
  renderChips(key); search();
}
function setProject(p) {
  F.project = p;
  $f("[data-pick=project]").value = p?.name || "";
  $f(".fd-pnote").textContent = p ? `ID ${p.id}` : "";
  search();
}
function renderChips(key) {
  $f(`[data-chips=${key}]`).innerHTML = F.chips[key].map((c, i) =>
    `<span class="fd-chip" title="${esc(c.mark)}">${esc(c.label)}<button data-unchip="${key}:${i}" aria-label="${esc(c.label)}を外す">×</button></span>`).join("");
}
function query() {
  return { text: clean($f("[data-q=text]").value), project: F.project?.id || "", from: $f("[data-q=from]").value, to: $f("[data-q=to]").value,
           periodFrom: clean($f("[data-q=periodFrom]").value), periodTo: clean($f("[data-q=periodTo]").value),
           ...Object.fromEntries(Object.entries(F.chips).map(([k, list]) => [k, list.map((c) => c.mark)])) };
}

/* ---------- 検索と一覧 ---------- */
async function search() {
  const seq = ++F.seq, q = query(), st = $f(".fd-status");
  st.className = "fd-status"; st.textContent = "検索しています…";
  try {
    const res = await F.opts.store.search(q);
    if (seq !== F.seq) return;
    F.rows = res.list;
    st.textContent = !res.total ? "合うデータはありません。条件を減らしてみてください"
      : res.total > res.list.length ? `${res.total} 件中、新しい ${res.list.length} 件を出しています。条件を足して絞り込んでください`
      : isEmptyQuery(q) ? `最近アップロードされたデータ ${res.total} 件（新しい順）` : `${res.total} 件`;
    st.classList.toggle("warn", res.total > res.list.length);
  } catch (e) {
    if (seq !== F.seq) return;
    F.rows = []; st.textContent = "検索できませんでした：" + e.message; st.classList.add("err");
  }
  renderList();
}
const verLabel = (v) => `v${v.no}`;
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${localDate(iso)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
function renderList() {
  const multi = F.opts.multiple, tb = $f(".fd-list tbody");
  tb.innerHTML = F.rows.map((r) => {
    const m = r.meta || {}, done = F.opts.opened.has(r.id), sel = F.picked.has(r.id), items = (m.items || []).map((it) => it.name);
    const conds = (m.conds || []).map((c) => c.name);
    const ver = F.vers.get(r.id);
    return `<tr data-id="${esc(r.id)}" class="${sel ? "sel" : ""}${done ? " done" : ""}">
      <td class="c-sel">${done ? `<span class="fd-done">読み込み済み</span>`
        : `<input type="${multi ? "checkbox" : "radio"}" name="fdSel" ${sel ? "checked" : ""} aria-label="${esc(r.title)}を選ぶ">`}</td>
      <td class="c-name"><b>${esc(r.title || "（無題）")}</b>${ver && !ver.latest ? ` <span class="fd-old">${verLabel(ver)}</span>` : ""}</td>
      <td class="c-proj">${r.project ? esc(r.project.name || r.project.id) : `<span class="faint">未設定</span>`}</td>
      <td class="c-period">${r.period ? esc(periodText(r.period)) : `<span class="faint">時期不明</span>`}</td>
      <td class="c-tags">${r.tags.map((t) => `<span class="fd-tag">${esc(t)}</span>`).join("")}</td>
      <td class="c-what" title="${esc([items.length && "項目：" + items.join("・"), conds.length && "条件：" + conds.join("・")].filter(Boolean).join("\n"))}">
        ${esc(items.slice(0, 4).join("・"))}${items.length > 4 ? `<span class="faint"> ほか ${items.length - 4}</span>` : ""}
        ${conds.length ? `<div class="sub">条件：${esc(conds.join("・"))}</div>` : ""}</td>
      <td class="c-at">${esc(localDate(r.uploadedAt))}<div class="sub">${esc(r.uploadedBy)}</div></td>
      <td class="c-more"><button class="fd-more${F.open.has(r.id) ? " on" : ""}" data-more aria-expanded="${F.open.has(r.id)}" title="中身と版を見る">▸</button></td></tr>
      ${F.open.has(r.id) ? `<tr class="fd-det" data-det="${esc(r.id)}"><td></td><td colspan="7">${detail(r)}</td></tr>` : ""}`;
  }).join("");
  renderFoot();
}
// 行を広げたときの中身（データの情報）と版の一覧
function detail(r) {
  const m = r.meta || {}, c = m.counts;
  const item = (it) => `${esc(it.name)}${it.unit ? `（${esc(it.unit)}）` : ""}${it.key ? `<span class="hint">${esc(it.key)}</span>` : ""}`;
  const vs = r.versions, cur = F.vers.get(r.id);
  const rows = [
    ["行属性", (m.attrs || []).map(esc).join("・") || "なし"],
    ["項目", (m.items || []).map(item).join("・") || "なし"],
    ["条件", (m.conds || []).map((x) => `${esc(x.name)}：${x.values.map(esc).join("・")}`).join("<br>") || "なし"],
    ["件数", c ? esc(`値 ${c.values}（NA ${c.na}）・縦持ち ${c.records} 行・表 ${c.rows} 行`) : ""],
    ["時期", r.period ? esc(periodText(r.period)) : `<span class="faint">時期不明（データの時期を入れる前にアップロードされたデータ）</span>`],
    ["初版", esc(when(r.firstUploadedAt))],
    ["版", !vs ? `<span class="faint">版の一覧を読んでいます…</span>` : typeof vs === "string" ? `<span class="err">${esc(vs)}</span>`
      : `<div class="fd-vers">${vs.slice().reverse().map((v) => `<label><input type="radio" name="fdVer_${esc(r.id)}" data-ver="${v.no}"
          ${(cur ? cur.no === v.no : v.latest) ? "checked" : ""}> ${verLabel(v)}　${esc(when(v.uploadedAt))}　${esc(v.uploadedBy)}${v.latest ? "（最新）" : ""}</label>`).join("")}</div>`],
  ];
  return `<dl class="fd-dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
async function toggleMore(id) {
  if (F.open.has(id)) F.open.delete(id); else F.open.add(id);
  renderList();
  const r = F.rows.find((x) => x.id === id);
  if (!F.open.has(id) || !r || Array.isArray(r.versions)) return;
  try { r.versions = versionsOf((await F.opts.store.versions({ id })).map((v) => ({ ...v, id })), id, r.uploadedAt); }
  catch (e) { r.versions = "版の一覧を読めませんでした：" + e.message; }
  renderList();
}
// 選ぶ・外す。単一のときは選び直し
function toggleRow(id, on) {
  const r = F.rows.find((x) => x.id === id);
  if (!r || F.opts.opened.has(id)) return;
  if (on === undefined) on = !F.picked.has(id);
  if (!F.opts.multiple) F.picked.clear();
  if (on) F.picked.set(id, r); else F.picked.delete(id);
  renderList();
}
function renderFoot() {
  const n = F.picked.size, go = $f("[data-fdgo]");
  go.disabled = !n;
  go.textContent = F.opts.multiple ? (n ? `加える（${n} 件）` : "加える") : "開く";
  $f(".fd-picked").innerHTML = !n ? `<span class="faint">${F.opts.multiple ? "加えるデータを選んでください（検索し直しても、選んだものは残ります）" : "開くデータを選んでください"}</span>`
    : (F.opts.multiple ? `<span class="lab">選んだもの</span>` : "") + [...F.picked.values()].map((r) => {
      const v = F.vers.get(r.id);
      return `<span class="fd-chip">${esc(r.title || "（無題）")}${v && !v.latest ? `（${verLabel(v)}）` : ""}${F.opts.multiple ? `<button data-unpick="${esc(r.id)}" aria-label="外す">×</button>` : ""}</span>`;
    }).join("");
}
async function go() {
  const picks = [...F.picked.values()];
  if (!picks.length) return;
  const st = $f(".fd-status"), btn = $f("[data-fdgo]");
  st.className = "fd-status"; st.textContent = "読み込んでいます…"; btn.disabled = true;
  try {
    const got = await Promise.all(picks.map(async (row) => {
      const version = F.vers.get(row.id) || { no: 0, latest: true, uploadedAt: row.uploadedAt, uploadedBy: row.uploadedBy };
      return { row, version, obj: await F.opts.store.get({ id: row.id, uploadedAt: version.uploadedAt }) };
    }));
    await F.opts.onOpen(got);
    F.dlg.close();
  } catch (e) { st.textContent = "開けませんでした：" + e.message; st.classList.add("err"); btn.disabled = false; }
}

/* ---------- ダイアログを作る（最初の1回） ---------- */
function build() {
  const d = document.createElement("dialog");
  d.className = "fd";
  const chipField = (k) => `<div class="fd-f fd-wide"><span class="lab">${FIELDS[k].label}</span><div class="fd-box"><span data-chips="${k}" class="fd-chips"></span>
    <input type="text" class="fd-pick" data-chip="${k}" spellcheck="false" autocomplete="off" placeholder="${FIELDS[k].ph}"></div></div>`;
  d.innerHTML = `<div class="fd-head"><h2>サーバーから開く</h2><span class="fd-lead"></span><span class="sp"></span><button class="fd-x" data-fdclose aria-label="閉じる">×</button></div>
    <div class="fd-q">
      <label class="fd-f"><span class="lab">名前</span><input type="search" data-q="text" spellcheck="false" autocomplete="off" placeholder="名前の一部（Enter で検索）"></label>
      <div class="fd-f" data-proj><span class="lab">プロジェクト</span><div class="fd-pw"><input type="text" class="fd-pick" data-pick="project" spellcheck="false" autocomplete="off" placeholder="名前か ID（▾ か Alt+↓ で一覧）"><span class="fd-pnote"></span></div></div>
      <div class="fd-f"><span class="lab">データの時期</span><span class="fd-dates"><input type="text" class="fd-year" data-q="periodFrom" inputmode="numeric" maxlength="4" placeholder="年" aria-label="この年から"> 年 〜
        <input type="text" class="fd-year" data-q="periodTo" inputmode="numeric" maxlength="4" placeholder="年" aria-label="この年まで"> 年</span></div>
      ${chipField("tags")}
      <div class="fd-f"><span class="lab">アップロード日</span><span class="fd-dates"><input type="date" data-q="from" aria-label="この日から"> 〜 <input type="date" data-q="to" aria-label="この日まで"></span></div>
      ${chipField("items")}${chipField("conds")}${chipField("attrs")}
    </div>
    <p class="fd-note" hidden></p>
    <div class="fd-bar"><span class="fd-status"></span><span class="sp"></span><button class="ghost small" data-fdclear>条件をクリア</button></div>
    <div class="fd-list"><table><thead><tr><th class="c-sel"></th><th>名前</th><th>プロジェクト</th><th>時期</th><th class="c-tags">タグ</th><th class="c-what">中身（項目・条件）</th><th>アップロード</th><th></th></tr></thead><tbody></tbody></table></div>
    <div class="fd-foot"><div class="fd-picked"></div><span class="sp"></span><button data-fdclose>キャンセル</button><button class="primary" data-fdgo>開く</button></div>
    <div class="fd-menu" hidden></div>`;
  document.body.appendChild(d);
  F.dlg = d;
  d.addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("[data-fdclose]")) { d.close(); return; }
    if (t.closest("[data-fdgo]")) { go(); return; }
    if (t.closest("[data-fdclear]")) {
      F.q = emptyQuery(); for (const k of Object.keys(F.chips)) { F.chips[k] = []; renderChips(k); }
      for (const i of d.querySelectorAll("[data-q]")) i.value = "";
      setNote(""); setProject(null); return;
    }
    const m = t.closest(".fd-menu div");
    if (m) { pickMenu(+m.dataset.i); return; }
    const un = t.closest("[data-unchip]");
    if (un) { const [k, i] = un.dataset.unchip.split(":"); F.chips[k].splice(+i, 1); renderChips(k); search(); return; }
    const up = t.closest("[data-unpick]");
    if (up) { F.picked.delete(up.dataset.unpick); renderList(); return; }
    const tr = t.closest("tr[data-id]");
    if (tr && t.closest("[data-more]")) { toggleMore(tr.dataset.id); return; }
    if (tr) { toggleRow(tr.dataset.id, t.matches("input[type=checkbox]") ? t.checked : F.opts.multiple ? undefined : true); return; }
    if (t.closest(".fd-box") && !t.closest("button")) t.closest(".fd-box").querySelector("input").focus();
  });
  d.addEventListener("dblclick", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr || F.opts.multiple || e.target.closest("[data-more]") || F.opts.opened.has(tr.dataset.id)) return;
    toggleRow(tr.dataset.id, true); go();
  });
  // 版を選ぶ
  d.addEventListener("change", (e) => {
    const no = e.target.dataset.ver;
    if (no == null) return;
    const id = e.target.closest("[data-det]").dataset.det, r = F.rows.find((x) => x.id === id), v = r?.versions?.find?.((x) => x.no === +no);
    if (!v) return;
    if (v.latest) F.vers.delete(id); else F.vers.set(id, v);
    if (!F.opts.opened.has(id)) toggleRow(id, true); else renderList(); // 版を選んだら、そのデータを選ぶ
  });
  for (const i of d.querySelectorAll("[data-q=from], [data-q=to]")) i.addEventListener("change", search);
  // データの時期：4桁そろったら（か空にしたら）探す
  for (const i of d.querySelectorAll(".fd-year")) {
    i.addEventListener("input", () => { const t = clean(i.value); if (!t || /^\d{4}$/.test(t)) search(); });
    i.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); search(); } });
  }
  const text = $f("[data-q=text]");
  let tm = 0;
  text.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(search, 400); });
  text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); clearTimeout(tm); search(); } });
  // 候補を出せる欄（プロジェクト・タグ・項目・条件の値・行属性）
  for (const inp of d.querySelectorAll("input.fd-pick")) {
    inp.addEventListener("input", (e) => {
      if (inp.dataset.pick === "project" && F.project && inp.value !== F.project.name) { F.project = null; $f(".fd-pnote").textContent = ""; search(); }
      if (e.inputType !== undefined || e.isTrusted) openMenuFor(inp, inp.value);
    });
    inp.addEventListener("mousedown", () => { inp.dataset.was = document.activeElement === inp ? "1" : ""; });
    inp.addEventListener("click", (e) => {
      if (inp.dataset.was || e.clientX > inp.getBoundingClientRect().right - 26) F.menu.inp === inp ? closeMenu() : openMenuFor(inp, "");
    });
    inp.addEventListener("focusout", () => setTimeout(() => { if (F.menu.inp === inp && !d.querySelector(".fd-menu:hover")) closeMenu(); }, 0));
    inp.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const M = F.menu, dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (M.inp !== inp && dir === 1 && e.altKey) { e.preventDefault(); openMenuFor(inp, ""); return; }
      if (M.inp === inp) {
        if (dir && !e.altKey) { e.preventDefault(); setOn(M.on + dir); return; }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
        if ((e.key === "Enter" || e.key === "Tab") && M.on >= 0) { e.preventDefault(); pickMenu(M.on); return; }
        closeMenu();
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const t = clean(inp.value);
        if (inp.dataset.pick === "project") {
          const d0 = projectDb(F.opts.site), hit = !t ? null : d0 && dbExact([d0], t);
          if (t && !hit) { setNote("プロジェクトは、一覧から選んでください（名前・同義語・ID で絞り込めます）"); return; }
          setNote(""); setProject(hit ? { id: hit.mark, name: hit.label } : null); return;
        }
        if (!t) { search(); return; }
        const c = FIELDS[inp.dataset.chip].free(t);
        if (typeof c === "string") { setNote(c); return; }
        addChip(inp.dataset.chip, c); inp.value = "";
      }
      if (e.key === "Backspace" && !inp.value && inp.dataset.chip && F.chips[inp.dataset.chip].length) {
        F.chips[inp.dataset.chip].pop(); renderChips(inp.dataset.chip); search();
      }
    });
  }
  // Esc：候補の一覧が出ていれば、一覧だけ閉じる
  d.addEventListener("cancel", (e) => { if (F.menu.inp) { e.preventDefault(); closeMenu(); } });
  d.addEventListener("close", closeMenu);
  d.querySelector(".fd-list").addEventListener("scroll", closeMenu);
}

export function openFinder({ site, store, getDb = () => null, multiple = false, opened = [], onOpen }) {
  F.opts = { site, store, getDb, multiple, opened: new Set(opened), onOpen };
  if (!F.dlg) build();
  F.picked.clear(); F.vers.clear(); F.open.clear(); F.rows = [];
  $f(".fd-lead").textContent = multiple ? "データセットとして加えるデータを選びます（複数選べます）" : "開くデータを1つ選びます（今の表と置き換わります。元に戻すで戻せます）";
  $f("[data-proj]").hidden = !projectDb(site);
  if (!projectDb(site)) F.project = null;
  setNote("");
  F.dlg.showModal();
  $f("[data-q=text]").focus();
  return { dialog: F.dlg, ready: search() };
}
