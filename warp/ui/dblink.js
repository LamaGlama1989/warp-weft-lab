/*
 * Warp Lab の画面：外部の DB との連携（組織の設定から読む DB・名前の欄の ID・ID のない名前の一覧・項目をまとめて連携）。
 */
import * as SITE from "../../shared/site.js";
import { $, LONG_TOAST_MS, el, esc, toast } from "../../shared/ui/dom.js";
import { clean } from "../model/values.js";
import { condById, itemById, vals } from "../model/table.js";
import { state, undo, store } from "./core.js";
import { structural } from "./side.js";
import { bandOps, renderItems } from "./bands.js";
import { closeChoice, filterItems, menu, placeTypePop, pop, popEdit, showMenu } from "./typepop.js";
import { renderAll } from "./render.js";
import { renderTplList } from "./toolbar.js";
import { renderMetaChip } from "./meta.js";

/* ---------- 外部の DB との連携（VISION.md「外部の DB との連携」） ----------
 * 連携する DB は組織の設定（../site/site.json。共通の部品 ../shared/site.js）から読む。設定がなければ連携の欄は出さない（プレーンな状態）。
 * 項目は it.db（連携する DB の id）と it.ref（その DB の ID）、条件は c.db と値ごとの v.ref で持つ。
 *   名前の欄で DB の名前を選ぶ（候補一覧から選ぶか、同じ名前を打って欄を離れる）と ID が付き、名前は DB の名前に固定する（欄は書き換えられない）。
 *   書き換えたいときは ID を外す。DB にない名前は自由に書けるが ID はなく、アップロードできない（ID のない名前の一覧を、管理者に頼める形で出す）。
 * 縦持ちデータでは、ID の列（名前は組織の設定で決まっている）を連携した列の横に足す（longData）。 */
export let site = { name: "", dbs: [], templates: [], tags: [] }; // 組織の設定（SITE.plainSite の形）
export const dbs = new Map();                 // DB の id → { status: "loading" | "ok" | "error", data, byClean, error }
export const itemDbs = () => site.dbs.filter((d) => d.link === "item");
export const condDbs = () => site.dbs.filter((d) => d.link === "cond");
export const siteDb = (id) => site.dbs.find((d) => d.id === id) || null;
export const projDb = () => site.dbs.find((d) => d.link === "project") || null; // プロジェクトの DB（なければプロジェクトを必須にしない）
export const keyCols = () => site.dbs.filter((d) => d.key.kind === "column").map((d) => d.key.column);
// 読んだ DB を入れる（名前で引けるように、整えた名前 → 行も作る）。
// 同義語でも引ける（bySyn）。正式名称が先で、ほかの行の正式名称と同じ同義語や、2つ以上の行にある同義語では引かない（どれか決められない）
export function setDbData(id, data) {
  const byClean = new Map(data.records.filter((r) => r.name).map((r) => [clean(r.name), r])), bySyn = new Map(), twice = new Set();
  for (const r of data.records) for (const s of r.synonyms || []) {
    const k = clean(s);
    if (!k || byClean.has(k)) continue;
    if (bySyn.has(k) && bySyn.get(k) !== r) twice.add(k); else bySyn.set(k, r);
  }
  for (const k of twice) bySyn.delete(k);
  dbs.set(id, { status: "ok", data, byClean, bySyn });
}
// テストから：組織の設定と DB の中身（DB の id → 読む前の JSON）を入れる。obj が null ならプレーンな状態
export function useSite(obj, data = {}) {
  site = SITE.readSite(obj);
  renderTplList();
  renderMetaChip();
  dbs.clear();
  for (const [id, raw] of Object.entries(data)) setDbData(id, SITE.readDb(siteDb(id), raw));
}
// DB を読む（fresh：読み直す）。読めたら、ID の付いた名前を DB の今の名前に合わせ（ID が正、名前は表示用）、ID のない名前に ID を付け直す
export async function loadDbs({ fresh = false } = {}) {
  const linked = site.dbs.filter((d) => d.link);
  if (!linked.length) return;
  await Promise.all(linked.map(async (d) => {
    if (!fresh) dbs.set(d.id, { status: "loading" });
    try {
      if (!store) throw new Error(`DB「${d.label}」を読めません（保管庫のフォルダにつながっていません）`);
      setDbData(d.id, await SITE.loadDb(store, d, { fresh }));
    }
    catch (e) { if (!dbs.get(d.id)?.data) dbs.set(d.id, { status: "error", error: e.message }); toast(e.message, LONG_TOAST_MS); }
  }));
  const synced = syncDbNames(), linkedNow = linkedNote(linkedNames().map((x) => linkByName(x.o, x.db, x.key, x.sib)));
  if (synced || linkedNow) {
    renderAll();
    toast([synced && `ID の付いた名前 ${synced} 件を、外部の DB の今の名前に合わせました`, linkedNow].filter(Boolean).join("。"), LONG_TOAST_MS);
  } else if (!fresh) renderAll();
}
export const refreshDbs = () => loadDbs({ fresh: true });
// 連携した名前（項目と条件の値と、データのプロジェクト）。o は名前を持つもの、key はその名前の欄、db は DB の id
export function linkedNames(st = state) {
  const out = [];
  if (projDb() && st.project?.name.trim()) out.push({ o: st.project, db: projDb().id, key: "name" });
  for (const it of st.items) if (it.db) out.push({ o: it, db: it.db, key: "name" });
  for (const c of st.conds) if (c.db) for (const v of vals(c)) out.push({ o: v, db: c.db, key: "text", sib: c.values });
  return out;
}
export function syncDbNames() {
  let n = 0;
  for (const x of linkedNames()) {
    const rec = x.o.ref && dbs.get(x.db)?.data?.byKey.get(x.o.ref);
    if (rec && rec.name && x.o[x.key] !== rec.name) { x.o[x.key] = rec.name; n++; }
  }
  return n;
}
// 名前に当たる DB の行（前後の空白や全角・半角の違いは見ない）。DB の名前（正式名称）に当たらなければ同義語で引く
export const dbMatch = (db, text) => { const s = dbs.get(db), k = clean(text); return s?.byClean?.get(k) || s?.bySyn?.get(k) || null; };
// 名前から ID を付ける。o は項目か条件の値、key はその名前の欄。名前は DB の名前（正式名称）にする。
// sib は o と並ぶもの（条件の値なら、その条件の値すべて）。同義語を置き換えると並ぶものと同じ名前になるときは、置き換えない
// （同じ値が2つになり、縦持ちで区別できない。データをまとめるかは人が決める）。
// 付かなければ false（置き換えなかったときは "clash"）。付いたら、同義語から正式名称に置き換えたときは "synonym"、DB の名前と同じだったときは "name"
export function linkByName(o, db, key, sib = []) {
  if (!db || o.ref) return false;
  const rec = dbMatch(db, o[key]);
  if (!rec) return false;
  const how = clean(o[key]) === clean(rec.name) ? "name" : "synonym";
  if (how === "synonym" && sib.some((x) => x !== o && clean(x[key]) === clean(rec.name))) return "clash";
  o[key] = rec.name; o.ref = rec.key;
  return how;
}
export const linked = (how) => how === "name" || how === "synonym";
// linkByName の結果を数えて知らせる文（何も付かなければ空）
export function linkedNote(hows) {
  const n = (h) => hows.filter((x) => x === h).length;
  return [n("name") && `外部の DB の名前と同じ ${n("name")} 件に ID を付けました`,
          n("synonym") && `外部の DB の同義語に当たった ${n("synonym")} 件を、正式名称に置き換えて ID を付けました`,
          n("clash") && `同義語に当たった ${n("clash")} 件は、正式名称の値が同じ条件にすでにあるので置き換えていません（ID なし）`].filter(Boolean).join("。");
}
// 項目・条件の値の欄で、DB の名前を選んだ（確定した）ら ID を付けて、欄を書き換えられなくする
export function linkFromInput(t) {
  const [kind, id, vid] = (t.dataset.k || "").split(":");
  const c = kind === "cv" ? condById(state, id) : null;
  const o = kind === "in" ? itemById(state, id) : c?.values.find((v) => v.id === vid), key = kind === "in" ? "name" : "text", before = o?.[key];
  const how = o && linkByName(o, kind === "in" ? o.db : c.db, key, c ? c.values : []);
  if (how === "clash") toast(`「${clean(before)}」は外部の DB の同義語ですが、正式名称の値がこの条件にすでにあるので置き換えていません`);
  if (!linked(how)) return false;
  structural(() => {}, { history: false, focus: t.dataset.k });
  toast(how === "synonym" ? `外部の DB の同義語「${clean(before)}」を、正式名称「${o[key]}」に置き換えました（ID ${o.ref}）`
                          : `外部の DB の名前を選びました（ID ${o.ref}）`);
  return true;
}
// 名前の欄に足す属性：ID があれば書き換えられなくし、なければ DB の名前の候補一覧を出せる欄にする（dbpick。右端の ▾ か Alt+↓ で一覧）
export function linkAttrs(o, db) {
  const d = db && siteDb(db);
  if (!d) return "";
  return o.ref ? ` readonly title="外部の DB「${esc(d.label)}」の名前（ID ${esc(o.ref)}）。書き換えるときは ID を外します"`
               : ` data-dbpick="${esc(d.id)}" title="外部の DB「${esc(d.label)}」の名前から選びます（文字を打つと候補が出ます。▾ か Alt+↓ で一覧）"`;
}
// DB の名前の候補一覧を出す（filter が空なら全部）。多すぎるときは先頭だけ出す
export const DB_MENU_MAX = 200;
export function openDbMenu(inp, filter) {
  const data = dbs.get(inp.dataset.dbpick)?.data;
  if (!data) { closeChoice(); return; }
  const q = clean(filter || "").toLowerCase(), names = filterItems(data.records.map((r) => r.name), q).slice(0, DB_MENU_MAX);
  if (!names.length) { closeChoice(); return; }
  // 選んだら：値を追加する欄なら、その名前を値として足す（addVals で ID が付く）。名前の欄なら input で ID が付く（linkFromInput）
  menu.pickFn = inp.dataset.addval != null ? (name) => bandOps.addVals(inp.dataset.addval, [name])
                                           : (name) => { inp.value = name; inp.dispatchEvent(new Event("input", { bubbles: true })); };
  showMenu(inp, names, q ? 0 : -1, names.map((n) => data.byName.get(n)?.key || ""));
}
// 入力の種類の設定に出す、項目の外部の DB の欄
export function dbPopHtml(it) {
  const d = it.db && siteDb(it.db), s = d && dbs.get(d.id), e = esc;
  const opts = `<option value="">連携しない</option>` + itemDbs().map((x) => `<option value="${e(x.id)}"${it.db === x.id ? " selected" : ""}>${e(x.label)}（${e(x.id)}）</option>`).join("");
  const st = !d ? `<p class="pop-note">連携すると、項目の名前を DB の名前から選び、DB の ID（${itemDbs().map((x) => e(x.key.column)).join("・")}）を縦持ちデータに付けます。</p>`
    : s?.status === "error" ? `<p class="pop-note warn">${e(s.error)}</p>`
    : s?.status !== "ok" ? `<p class="pop-note">DB を読んでいます…</p>`
    : it.ref ? `<p class="pop-note">ID <b>${e(it.ref)}</b>。名前は DB の名前に固定しています。</p><button class="small" data-unref>ID を外す（名前を書き換えられるようにする）</button>`
    : `<p class="pop-note warn">ID がありません。項目の名前の欄で、DB の名前から選んでください（候補が出ます）。DB にない名前は、DB の管理者に ID を付けてもらうまでアップロードできません。</p>`;
  return `<div class="pop-db"><div class="pop-h">外部の DB と連携</div><select data-db aria-label="この項目と連携する外部の DB">${opts}</select>${st}</div>`;
}
// 項目の連携を変える（設定の欄は開いたまま、項目の欄の名前も書き換えられるか変える）
export function itemLinkEdit(id, fn) {
  popEdit(id, fn);
  renderItems();
  if (pop.id) placeTypePop();
}
// 見出しに出す ID（連携した項目・条件の値だけ）。ID がなければ「ID なし」の印
export function dbTag(lv, v, col) {
  let o = null, db = null;
  if (lv.t === "item") { o = col.item; db = o.db; }
  else if (lv.t === "cond" && lv.c.db) { o = lv.c.values.find((x) => x.id === v.k); db = lv.c.db; }
  const d = db && siteDb(db);
  if (!o || !d) return null;
  const t = el("span", "dbid" + (o.ref ? "" : " miss"), o.ref || "ID なし");
  t.title = o.ref ? `外部の DB「${d.label}」の ID` : `外部の DB「${d.label}」の ID がありません（アップロードできません）`;
  return t;
}
// ID のない名前（アップロードできない）。DB ごとにまとめる
export function missingIds() {
  const by = new Map();
  for (const x of linkedNames()) {
    const n = String(x.o[x.key]).trim();
    if (x.o.ref || !n || !siteDb(x.db)) continue;
    if (!by.has(x.db)) by.set(x.db, new Set());
    by.get(x.db).add(n);
  }
  return [...by].map(([db, names]) => ({ db: siteDb(db), names: [...names] }));
}
// DB の管理者に頼む文（そのままコピーして送れる形）
export const missingText = (miss) => `外部の DB に、次の名前の ID を付けてください。\n（Warp Lab の表「${state.title.trim() || "無題"}」から）\n\n` +
  miss.map((m) => `■ ${m.db.label}（${m.db.id}）\n` + m.names.map((n) => `・${n}`).join("\n")).join("\n\n");
export function openMissing(miss) {
  $("dbMissText").value = missingText(miss);
  $("dbMissDlg").showModal();
  $("dbMissText").select();
}
export function setupDb() {
  $("dbMissCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("dbMissText").value); }
    catch { $("dbMissText").select(); document.execCommand("copy"); }
    toast("コピーしました");
  });
  $("dbMissDlg").addEventListener("click", (e) => { if (e.target.closest("[data-dbmissclose]")) $("dbMissDlg").close(); });
}
/* ---------- 項目をまとめて外部の DB と連携（VISION.md「項目をまとめて連携する」） ----------
 * 手元のデータを取り込んだあとなど、名前を書いた項目が多いときに使う。項目の一覧で、DB の名前・同義語に当たるかと、
 * 連携したあとの名前（正式名称）・ID を見せてから、選んだ項目をまとめて連携する（1回の元に戻すで戻せる）。
 * 判定（bulkPlan）と適用（bulkLink）は画面に触らないので、テストから呼べる */
// 項目ごとの判定（項目の順）。status：
//   name（DB の名前と同じ）・synonym（同義語に当たる。正式名称に置き換える） … 最初から選ぶ
//   miss（DB にない。選ぶと ID なしで連携する。ID が付くまでアップロードできない） … 最初は選ばない
//   clash（置き換えると、ほかの項目と同じ名前になる。with はその項目の名前）・linked（もう連携している）・empty（名前が空） … 選べない
export function bulkPlan(db, items = state.items) {
  const plan = items.map((it) => {
    if (it.db) return { it, status: "linked" };
    if (!clean(it.name)) return { it, status: "empty" };
    const rec = dbMatch(db, it.name);
    if (!rec) return { it, status: "miss" };
    return { it, rec, status: clean(it.name) === clean(rec.name) ? "name" : "synonym" };
  });
  // 同義語を置き換えると重なるもの：正式名称と同じ名前の項目がある、または同じ正式名称になる同義語の項目がほかにもある（どれを残すかは人が決める）
  const clashes = plan.map((p) => p.status === "synonym" &&
    plan.find((q) => q !== p && (clean(q.it.name) === clean(p.rec.name) || (q.status === "synonym" && q.rec === p.rec))));
  plan.forEach((p, i) => { if (clashes[i]) Object.assign(p, { status: "clash", with: clashes[i].it.name }); });
  return plan;
}
export const bulkHit = (p) => p.status === "name" || p.status === "synonym";
export const bulkCan = (p) => bulkHit(p) || p.status === "miss";
// ids の項目をまとめて db と連携する（選べないものは飛ばす）。知らせる文を返す（何もしなければ空）
export function bulkLink(db, ids) {
  const pick = new Set(ids), plan = bulkPlan(db).filter((p) => pick.has(p.it.id) && bulkCan(p));
  if (!plan.length) return "";
  structural(() => {
    for (const p of plan) {
      p.it.db = db;
      if (p.rec) { p.it.name = p.rec.name; p.it.ref = p.rec.key; }
    }
  });
  const miss = plan.filter((p) => p.status === "miss").length;
  return [linkedNote(plan.map((p) => bulkHit(p) && p.status)),
          miss && `DB にない ${miss} 件を、ID なしで連携しました（DB の管理者に ID を付けてもらうまで、アップロードできません）`].filter(Boolean).join("。");
}
// ダイアログ。db：選んでいる DB の id、on：選んでいる項目の id（null なら、DB を読めたときに最初の選び方にする）
export const bulk = { db: "", on: null };
export function openBulkLink() {
  const ds = itemDbs();
  if (!ds.length) return;
  // 最初は、当たる項目がいちばん多い DB（同じなら設定の順で先のもの）
  const hits = (d) => (dbs.get(d.id)?.status === "ok" ? bulkPlan(d.id).filter(bulkHit).length : -1);
  bulk.db = ds.reduce((a, d) => (hits(d) > hits(a) ? d : a)).id;
  bulk.on = null;
  renderBulk();
  $("bulkDlg").showModal();
}
export function renderBulk() {
  const e = esc, s = dbs.get(bulk.db);
  $("blDb").innerHTML = itemDbs().map((x) => `<option value="${e(x.id)}"${x.id === bulk.db ? " selected" : ""}>${e(x.label)}（${e(x.id)}）</option>`).join("");
  const ready = s?.status === "ok";
  $("blState").textContent = !ready ? (s?.status === "error" ? s.error : "DB を読んでいます…") : "";
  $("blState").hidden = ready;
  const plan = ready ? bulkPlan(bulk.db) : [];
  if (ready && !bulk.on) bulk.on = new Set(plan.filter(bulkHit).map((p) => p.it.id));
  const on = bulk.on || new Set();
  const label = (p) => {
    const it = p.it, ld = it.db && siteDb(it.db);
    switch (p.status) {
      case "name": return ["名前と一致", ""];
      case "synonym": return ["同義語。正式名称に置き換えます", ""];
      case "clash": return [clean(p.with) === clean(p.rec.name) ? `置き換えると「${p.with}」と同じ名前になるので、連携しません` : `「${p.with}」も同じ正式名称になるので、連携しません`, "warn"];
      case "miss": return on.has(it.id) ? ["ID なしで連携します（アップロードできません）", "warn"] : ["DB にない", ""];
      case "linked": return [`連携済み（${ld ? ld.label : it.db}・${it.ref || "ID なし"}）`, ""];
      default: return ["名前が空", ""];
    }
  };
  $("blList").innerHTML = !ready ? "" : `<table><thead><tr><th></th><th>今の名前</th><th>連携したあとの名前</th><th>ID</th><th>判定</th></tr></thead><tbody>` +
    plan.map((p) => {
      const [txt, cls] = label(p), can = bulkCan(p), it = p.it, to = p.rec && p.status !== "clash" ? p.rec.name : it.name;
      return `<tr class="${can ? "" : "off"}${on.has(it.id) && can ? " on" : ""}"><td><input type="checkbox" data-bl="${e(it.id)}" aria-label="「${e(it.name)}」を連携する"${on.has(it.id) && can ? " checked" : ""}${can ? "" : " disabled"}></td>` +
        `<td>${e(it.name) || "（空欄）"}</td><td class="${p.status === "synonym" ? "to syn" : "to"}">${e(to)}</td>` +
        `<td class="id">${e(p.status === "linked" ? it.ref || "" : p.rec && p.status !== "clash" ? p.rec.key : "")}</td><td class="st ${cls}">${e(txt)}</td></tr>`;
    }).join("") + `</tbody></table>`;
  const n = (f) => plan.filter(f).length, picked = plan.filter((p) => bulkCan(p) && on.has(p.it.id)).length;
  $("blSum").textContent = ready ? [`当たる ${n(bulkHit)} 件`, `DB にない ${n((p) => p.status === "miss")} 件`,
    n((p) => p.status === "clash") && `重なる ${n((p) => p.status === "clash")} 件`, n((p) => p.status === "linked") && `連携済み ${n((p) => p.status === "linked")} 件`].filter(Boolean).join("・") : "";
  $("blGo").textContent = `${picked} 件を連携`;
  $("blGo").disabled = !picked;
  for (const b of $("bulkDlg").querySelectorAll("[data-blpick]")) b.disabled = !ready;
}
export function setupBulk() {
  {
    const d = $("bulkDlg");
    $("btnBulkLink").addEventListener("click", openBulkLink);
    $("blDb").addEventListener("change", (ev) => { bulk.db = ev.target.value; bulk.on = null; renderBulk(); });
    d.addEventListener("change", (ev) => {
      const id = ev.target.dataset.bl;
      if (id == null || !bulk.on) return;
      if (ev.target.checked) bulk.on.add(id); else bulk.on.delete(id);
      renderBulk();
      d.querySelector(`[data-bl="${CSS.escape(id)}"]`)?.focus(); // 一覧を作り直しても、押した欄にフォーカスを残す
    });
    d.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b || b.disabled) return;
      if (b.dataset.blclose != null) d.close();
      else if (b.dataset.blpick) {
        bulk.on = new Set(bulkPlan(bulk.db).filter(b.dataset.blpick === "all" ? bulkCan : bulkHit).map((p) => p.it.id));
        renderBulk();
      }
    });
    $("blGo").addEventListener("click", () => {
      const note = bulkLink(bulk.db, [...(bulk.on || [])]);
      d.close();
      if (note) toast(`${note}。元に戻すと連携する前に戻ります`, LONG_TOAST_MS, { label: "元に戻す（Ctrl+Z）", run: undo });
    });
  }
}
// 組織の設定を差し替える（ほかのモジュールから）
export function setSite(s) { site = s; }
