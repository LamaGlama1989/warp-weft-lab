/*
 * Warp Lab の画面：データの情報（名前・プロジェクト・時期・タグ）のダイアログ。
 */
import { guessPeriod, periodText, readPeriod } from "../../shared/long.js";
import { $, el, toast } from "../../shared/ui/dom.js";
import { clean, fixMsg } from "../model/values.js";
import { pushHistory, state } from "./core.js";
import { closeChoice, filterItems, menu, pickChoice, pop, setMenuOn, showMenu } from "./typepop.js";
import { longData } from "./longview.js";
import { DB_MENU_MAX, dbMatch, dbs, projDb, site } from "./dblink.js";
import { scheduleSave } from "./render.js";
import { syncForm } from "./toolbar.js";

/* ---------- データの情報（名前・プロジェクト・時期・タグ。VISION.md「データの情報」） ----------
 * 名前は表のタイトル（state.title）。プロジェクトは state.project（{ name, ref }。ref はプロジェクトの DB の ID）、タグは state.tags。
 * プロジェクトは、組織の設定にプロジェクトの DB（link: project）があるときだけ使い、そのときはアップロードに必須。
 *   DB の名前・同義語・ID のどれかで選ぶ。DB にない名前も入れられるが ID がなく、項目と同じく管理者に ID を付けてもらうまでアップロードできない（missingIds）。
 * データの時期は state.period（{ from, to } の年。試験を行った時期）。アップロードに必須。まだ入れていなければ、ダイアログを開いたときに表の日付から案を入れる。
 * タグの候補は組織の設定の tags。候補にないタグも付けられる。作業ファイル（.warp）にも保存する。
 * 組織のテンプレートから作った表では、名前・プロジェクト・タグをすべて空にし、作業ファイルから作った表では引き継ぐ（fromTemplate） */
// アップロードに足りないデータの情報
export const metaNeeds = () => [!state.title.trim() && "名前", projDb() && !state.project.name.trim() && "プロジェクト", !state.period && "データの時期"].filter(Boolean);
// 表の日付から出したデータの時期の案（longData の縦持ちデータから。../shared/long.js の guessPeriod）
export const periodGuess = () => { try { const { columns, rows } = longData(); return guessPeriod(columns, rows); } catch { return null; } };
export function renderMetaChip() {
  if (!state) return;
  const pd = projDb(), p = state.project.name.trim(), n = state.tags.length;
  const parts = [pd && (p || "プロジェクト未設定"), periodText(state.period), n ? `タグ ${n}` : !pd && "タグなし"].filter(Boolean), t = state.title.trim();
  $("mfTitle").textContent = t || "表のタイトル（無題）";
  $("mfTitle").classList.toggle("mf-empty", !t);
  $("metaChip").textContent = parts.join("・");
  $("btnMeta").classList.toggle("warn", !!pd && !p);
  $("btnMeta").title = "データの情報（名前・プロジェクト・時期・タグ）。押すと変えられます" +
    (p ? `\nプロジェクト：${p}${state.project.ref ? `（${state.project.ref}）` : "（ID なし）"}` : "") + (n ? `\nタグ：${state.tags.join("・")}` : "");
}
export const md = { tags: [], then: null, guess: null }; // ダイアログで編集中のタグと、決定したあとに続けること（アップロード）と、表から出した時期の案
// プロジェクトの欄の文字に当たる DB の行（名前・同義語・ID）
export const projMatch = (text) => { const d = projDb(); return d && (dbMatch(d.id, text) || dbs.get(d.id)?.data?.byKey.get(clean(text)) || null); };
export function openMeta({ then = null } = {}) {
  md.tags = [...state.tags]; md.then = then;
  $("mdName").value = state.title;
  $("mdProj").value = state.project.name;
  // データの時期：まだ入れていなければ、表の日付から出した案を入れておく（決定するまで表には入らない）
  md.guess = periodGuess();
  const p = state.period || md.guess;
  $("mdFrom").value = p ? p.from : ""; $("mdTo").value = p && p.to !== p.from ? p.to : "";
  const pd = projDb();
  $("mdProjRow").hidden = !pd;
  const need = metaNeeds();
  showMetaNeed(then && need);
  $("mdGo").textContent = then ? "決定してアップロード" : "決定";
  renderMetaProj(); renderMetaTags(); renderMetaPeriod();
  $("metaDlg").appendChild($("choiceMenu")); // 候補一覧をダイアログの中に出す（閉じたら戻す）
  $("metaDlg").showModal();
  (need.length && then ? metaField(need[0]) : $("mdName")).focus();
}
export const metaField = (need) => ({ 名前: $("mdName"), プロジェクト: $("mdProj"), データの時期: $("mdFrom") }[need]);
// ダイアログの欄のデータの時期。空なら null、年として読めなければ false
export function mdPeriod() {
  const f = clean($("mdFrom").value), t = clean($("mdTo").value);
  if (!f && !t) return null;
  return readPeriod({ from: f, to: t || f }) || false;
}
export function renderMetaPeriod() {
  const p = mdPeriod(), g = md.guess, note = $("mdPeriodNote");
  note.className = "pop-note";
  if (p === false) { note.textContent = "年は4桁の数で入れてください（終わりの年は、始めの年と同じか後）。"; note.classList.add("warn"); return; }
  const fromTable = g ? `表の日付（${g.cols.join("・")}）からは ${periodText(g)}。` : "";
  note.textContent = !p ? (fromTable || "試験を行った年です。表に日付や試験年の列がないので、入れてください。")
    : g && !state.period && p.from === g.from && p.to === g.to ? `${fromTable}案として入れました。合っているか確かめてください。`
    : `試験を行った年です（1年なら終わりは空でよい）。${fromTable}`;
}
// アップロードの前の案内。need はまだ空の必須の欄（空の配列なら、確かめてもらう案内だけ）。false なら出さない
export function showMetaNeed(need) {
  $("mdNeed").hidden = !need;
  $("mdNeed").innerHTML = !need ? "" : need.length ? `<li class="warn">アップロードには、${need.join("と")}が必要です。</li>`
    : `<li>アップロードする前に、名前・プロジェクト・時期・タグがこのデータに合っているか確かめてください（作り始めに仮に入れたままになっていないか）。</li>`;
}
export function renderMetaProj() {
  const pd = projDb();
  if (!pd) return;
  const s = dbs.get(pd.id), t = clean($("mdProj").value), rec = t && projMatch(t), note = $("mdProjNote");
  note.className = "pop-note";
  if (!t) note.textContent = `プロジェクトの DB「${pd.label}」から選びます。`;
  else if (s?.status === "error") { note.textContent = s.error; note.classList.add("warn"); }
  else if (s?.status !== "ok") note.textContent = "DB を読んでいます…";
  else if (rec) note.textContent = (clean(rec.name) === t ? "" : `「${rec.name}」にします。`) + `ID ${rec.key}`;
  else { note.textContent = "DB にない名前です。ID がないので、DB の管理者に ID を付けてもらうまでアップロードできません。"; note.classList.add("warn"); }
}
export function renderMetaTags() {
  const cand = new Set(site.tags), on = new Set(md.tags);
  $("mdTags").replaceChildren(...md.tags.map((t, i) => {
    const c = el("span", "md-tag" + (cand.has(t) ? "" : " free"), t);
    if (!cand.has(t)) c.title = "候補にないタグ";
    const x = el("button", "", "×");
    x.title = `「${t}」を外す`; x.dataset.mdrm = i;
    c.appendChild(x);
    return c;
  }));
  const rest = site.tags.filter((t) => !on.has(t));
  $("mdCands").replaceChildren(...rest.map((t) => { const b = el("button", "small", "＋ " + t); b.dataset.mdcand = t; b.title = "このタグを付ける"; return b; }));
}
/* 候補一覧（選択肢のセル・外部の DB の名前の欄と同じ #choiceMenu を使う）。モーダルのダイアログの外の要素は前に出ないので、
 * ダイアログを開いているあいだは候補一覧をダイアログの中に移す（閉じたら戻す） */
// プロジェクト：DB の名前・同義語・ID に、打った文字を含むもの（filter が空なら全部）。右に ID を添える
export function openProjMenu(inp, filter) {
  const d = projDb(), data = d && dbs.get(d.id)?.data;
  if (!data) { closeChoice(); return; }
  const q = clean(filter || "").toLowerCase(), hit = (s) => String(s).toLowerCase().includes(q);
  const recs = data.records.filter((r) => r.name && (!q || hit(r.name) || hit(r.key) || r.synonyms.some(hit)));
  const names = filterItems(recs.map((r) => r.name), q), list = (names.length ? names : recs.map((r) => r.name)).slice(0, DB_MENU_MAX);
  if (!list.length) { closeChoice(); return; }
  menu.pickFn = (name) => { inp.value = name; renderMetaProj(); };
  showMenu(inp, list, q ? 0 : -1, list.map((n) => data.byName.get(n)?.key || ""));
}
// タグ：まだ付けていない候補のうち、打った文字を含むもの
export function openTagMenu(inp, filter) {
  const q = clean(filter || "").toLowerCase(), list = filterItems(site.tags.filter((t) => !md.tags.includes(t)), q);
  if (!list.length) { closeChoice(); return; }
  menu.pickFn = (t) => { addMetaTag(t); inp.value = ""; };
  showMenu(inp, list, q ? 0 : -1);
}
export const mdMenuOf = (inp) => (inp.id === "mdProj" ? openProjMenu : openTagMenu);
export function addMetaTag(text) {
  const t = clean(text);
  if (t && !md.tags.includes(t)) md.tags.push(t);
  renderMetaTags();
}
export function setupMeta() {
  {
    const d = $("metaDlg");
    $("btnMeta").addEventListener("click", () => openMeta());
    d.addEventListener("close", () => { closeChoice(); document.body.appendChild($("choiceMenu")); });
    $("mdProj").addEventListener("input", renderMetaProj);
    for (const id of ["mdFrom", "mdTo"]) $(id).addEventListener("input", renderMetaPeriod);
    for (const inp of d.querySelectorAll("input.md-pick")) {
      // 打った文字で絞り込む。右端の ▾ の辺りを押すか、入っている欄をもう一度押すと開く・閉じる
      inp.addEventListener("input", (e) => { if (e.inputType) mdMenuOf(inp)(inp, inp.value); });
      inp.addEventListener("mousedown", () => { inp.dataset.wasFocused = document.activeElement === inp ? "1" : ""; });
      inp.addEventListener("click", (e) => {
        if (inp.dataset.wasFocused || e.clientX > inp.getBoundingClientRect().right - 26) menu.inp === inp ? closeChoice() : mdMenuOf(inp)(inp, "");
      });
      inp.addEventListener("focusout", () => { if (menu.inp === inp) closeChoice(); });
      // Alt+↓ で開く。開いているあいだは ↑↓ で選び、Enter で決める、Esc で閉じる（ダイアログは閉じない）
      inp.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        const dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (menu.inp !== inp && dir === 1 && e.altKey) { e.preventDefault(); mdMenuOf(inp)(inp, ""); return; }
        if (menu.inp === inp) {
          if (dir && !e.altKey) { e.preventDefault(); setMenuOn(menu.on < 0 && dir < 0 ? -1 : menu.on + dir); return; }
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeChoice(); return; }
          if ((e.key === "Enter" || e.key === "Tab") && menu.on >= 0) { e.preventDefault(); pickChoice(menu.on); return; }
          closeChoice();
        }
        // タグの欄：Enter で打った文字をタグにする（候補にないタグも付けられる）
        if (inp.id === "mdTagIn" && e.key === "Enter") { e.preventDefault(); addMetaTag(inp.value); inp.value = ""; }
      });
    }
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.mdclose != null) d.close();
      else if (b.id === "mdTagAdd") { addMetaTag($("mdTagIn").value); $("mdTagIn").value = ""; $("mdTagIn").focus(); }
      else if (b.dataset.mdrm != null) { md.tags.splice(+b.dataset.mdrm, 1); renderMetaTags(); }
      else if (b.dataset.mdcand != null) addMetaTag(b.dataset.mdcand);
    });
    $("mdGo").addEventListener("click", () => {
      const rawName = $("mdName").value, name = clean(rawName), t = clean($("mdProj").value), rec = t && projMatch(t);
      const project = !projDb() || !t ? { name: "" } : rec ? { name: rec.name, ref: rec.key } : { name: t };
      const period = mdPeriod();
      if (period === false) { renderMetaPeriod(); $("mdFrom").focus(); return; } // 年として読めないときは閉じない
      // アップロードに進むときは、必須の欄が空ならダイアログを閉じずに知らせる
      const need = [!name && "名前", projDb() && !t && "プロジェクト", !period && "データの時期"].filter(Boolean);
      if (md.then && need.length) { showMetaNeed(need); metaField(need[0]).focus(); return; }
      if ($("mdTagIn").value.trim()) { addMetaTag($("mdTagIn").value); $("mdTagIn").value = ""; } // 打ちかけのタグも付ける
      const changed = name !== state.title || JSON.stringify(project) !== JSON.stringify(state.project) || JSON.stringify(md.tags) !== JSON.stringify(state.tags)
        || JSON.stringify(period) !== JSON.stringify(state.period);
      if (changed) {
        pushHistory();
        state.title = name; state.project = project; state.tags = [...md.tags]; state.period = period;
        syncForm(); scheduleSave();
      }
      const then = md.then;
      d.close();
      if (name !== rawName.trim()) toast(fixMsg([rawName])); // 名前の表記を整えたら知らせる
      if (then) then();
    });
  }
}
