/*
 * Weft Lab の画面：「DB と連携」のタブ（外部の DB の情報を、つないだ表に横に付ける。処理は ../dblink.js）。
 */
import { loadDb, readDb, readSite } from "../../shared/site.js";
import { chosenCols, dbCols, partCols } from "../dblink.js";
import { $, esc } from "../../shared/ui/dom.js";
import { dbData, dbState, edit, fmt, refresh, setSite, site, view, work, store } from "./core.js";
import { renderServerBtns } from "./datasets.js";

/* ---------- DB と連携：外部の DB の情報を、つないだ表に横に付ける（dblink.js） ----------
 * DB ごとのカード。行属性から鍵を作る DB は、つないでいるかがデータに書かれていないので常に出し、一番上に置く（部品に当たる列を選ぶ）。
 * ID の列を持つ DB は、つないだデータにその列があるときだけ、そのあとに出す。並びはどちらも組織の設定（site.json）に書いた順 */
export const shownDbs = () => [...site.dbs.filter((d) => d.key.kind === "compose"),
                        ...site.dbs.filter((d) => d.key.kind === "column" && view.j0.header.includes(d.key.column))];
export function renderDb() {
  const h = view.j0.classCols, e = esc, list = shownDbs();
  if (!list.length) { $("dbCards").innerHTML = `<div class="empty">連携できる DB がありません（つないだデータに、外部の DB の ID の列がありません）</div>`; return; }
  $("dbCards").innerHTML = list.map((db) => {
    const set = work.link[db.id] || {}, x = view.link[db.id], d = dbData[db.id], st = dbState[db.id];
    const keyName = db.key.kind === "column" ? db.key.column : db.key.name;
    const parts = db.key.kind !== "compose" ? "" : `<div class="dbparts">${partCols(db, h, set).map((c, i) => {
      const p = db.key.parts[i];
      return `<label>${e(p.label)}${p.digits ? `<small>（${p.digits} 桁）</small>` : ""}<select data-dbpart="${e(db.id)}" data-i="${i}" aria-label="${e(p.label)}に当たる列">
        <option value="">（列を選ぶ）</option>${h.map((n) => `<option ${n === c ? "selected" : ""}>${e(n)}</option>`).join("")}</select></label>`;
    }).join("")}</div>`;
    const lines = [];
    if (st && st !== "ok") lines.push(`<p class="${st === "loading" ? "" : "warn"}">${st === "loading" ? "DB を読んでいます…" : e(st)}</p>`);
    if (!x.ok && x.why && st === "ok") lines.push(`<p class="warn">${e(x.why)}</p>`);
    if (x.ok) {
      lines.push(`<p>${fmt(x.keyed)} 行に鍵（${e(keyName)}）があり、そのうち ${fmt(x.found)} 行が DB に見つかりました${x.keyed < view.j.rows.length ? `（鍵のない行 ${fmt(view.j.rows.length - x.keyed)} 行）` : ""}</p>`);
      if (x.unbuilt.size) lines.push(`<p class="warn">鍵を作れない行：${[...x.unbuilt].map(([w, n]) => `${e(w)} ${fmt(n)} 行`).join("・")}</p>`);
      if (x.missing.size) lines.push(`<p class="warn">DB に見つからない鍵（${fmt(x.missing.size)} 種類）：${[...x.missing].slice(0, 20).map(([k, n]) => `<code>${e(k)}</code> ${fmt(n)} 行`).join("・")}${x.missing.size > 20 ? "…" : ""}</p>`);
    }
    const chosen = d ? chosenCols(db, d, set) : [];
    const cols = !d ? "" : `<div class="dbcols"><span class="lab">付ける列</span>${dbCols(db, d).map((c) =>
      `<label><input type="checkbox" data-dbcol="${e(db.id)}" value="${e(c)}" ${chosen.includes(c) ? "checked" : ""} aria-label="${e(db.id)}_${e(c)} を付ける"> ${e(db.id)}_${e(c)}</label>`).join("")}
      ${db.key.kind === "compose" ? `<span class="note">作った鍵の列（${e(keyName)}）も付けます</span>` : ""}</div>`;
    return `<div class="tcard dbcard${set.on && x.added.length ? " on" : ""}">
      <div class="head"><label class="dbon"><input type="checkbox" data-dbon="${e(db.id)}" ${set.on ? "checked" : ""} ${x.ok && d ? "" : "disabled"} aria-label="「${e(db.label)}」の DB の情報を横に付ける">
        <b>${e(db.label)}</b></label><code>${e(db.id)}</code><div class="spacer"></div><span class="key">鍵：${e(keyName)}</span></div>
      ${parts}<div class="dbstat">${lines.join("")}</div>${cols}
      ${x.added.length ? `<p class="added">付けた列：${x.added.map(e).join("・")}</p>` : ""}
    </div>`;
  }).join("");
}
export function setupDb() {
  $("v-db").addEventListener("change", (e) => {
    const t = e.target, db = site.dbs.find((d) => d.id === (t.dataset.dbon || t.dataset.dbcol || t.dataset.dbpart));
    if (!db) return;
    const set = () => (work.link[db.id] ||= { on: false });
    if (t.dataset.dbon) edit(`「${db.label}」の DB を${t.checked ? "横に付ける" : "外す"}`, () => { set().on = t.checked; });
    else if (t.dataset.dbcol) {
      const cols = [...$("v-db").querySelectorAll(`[data-dbcol="${CSS.escape(db.id)}"]:checked`)].map((x) => x.value);
      edit(`「${db.label}」の付ける列を変える`, () => { set().cols = cols; });
    } else {
      const i = +t.dataset.i;
      edit(`「${db.label}」の鍵の「${db.key.parts[i].label}」の列を選ぶ`, () => {
        const s = set();
        s.parts = partCols(db, view.j0.classCols, s);
        s.parts[i] = t.value;
      });
    }
  });
}
// 組織の設定と DB を読む（起動のとき）。読めた DB から、つないだ表に付ける
export async function loadDbs() {
  await Promise.all(site.dbs.map(async (db) => {
    dbState[db.id] = "loading";
    try {
      if (!store) throw new Error("保管庫のフォルダにつながっていません");
      dbData[db.id] = await loadDb(store, db); dbState[db.id] = "ok";
    }
    catch (e) { dbState[db.id] = e.message; }
  }));
  refresh();
}
// テストから：組織の設定と DB の中身（DB の id → 読む前の JSON）を入れる。obj が null ならプレーンな状態
export function useSite(obj, data = {}) {
  setSite(readSite(obj));
  renderServerBtns();
  for (const k of Object.keys(dbData)) { delete dbData[k]; delete dbState[k]; }
  for (const [id, raw] of Object.entries(data)) { dbData[id] = readDb(site.dbs.find((d) => d.id === id), raw); dbState[id] = "ok"; }
  refresh();
}
