/*
 * Warp Lab の画面：サイドバーの項目の欄と条件の欄（帯の表）。
 */
import { iname } from "../../shared/long.js";
import { $, LONG_TOAST_MS, esc, toast } from "../../shared/ui/dom.js";
import { clean, colType } from "../model/values.js";
import { ITEM, applies, cname, condById, dataCount, freeHue, itemById, keyHas, mkItem, mkVal, newId, parseKey, purge, setApplies, used, vals, vtext } from "../model/table.js";
import { model, pushHistory, restore, state, ui } from "./core.js";
import { badgeHtml, decorateBands, decorateLists, focusTarget, structural, wireDrag } from "./side.js";
import { closeChoice, menu, openTypePop, pickChoice, pop, setMenuOn } from "./typepop.js";
import { highlightHeader, move, renderGrid } from "./grid.js";
import { condDbs, itemDbs, linkAttrs, linkByName, linkFromInput, linked, linkedNote, openDbMenu, renderBulk, siteDb } from "./dblink.js";
import { refresh, renderAll } from "./render.js";
import { deletedToast } from "./toolbar.js";

/* ---------- 測った値：項目（行）× 条件（列）の帯の表 ---------- */
export function renderBands() {
  if (ui.selCond && !condById(state, ui.selCond)) ui.selCond = null;
  renderItems();
  renderBandTable();
  renderEditor();
}
/* ---------- 項目の欄：1行は「⋮⋮・名前・単位・入力・×」 ---------- */
export function renderItems() {
  const e = esc;
  $("items").innerHTML = `<div class="colhead"><span class="c-h"></span><span class="c-n">名前</span><span class="c-2">単位</span><span class="c-t">入力</span><span class="c-x"></span></div>` +
    (state.items.length ? "" : `<div class="none">まだありません（例: 草丈、体重、血圧）</div>`) +
    state.items.map((it) => `<div class="trow" data-id="${e(it.id)}">
      <span class="handle" title="ドラッグして並べ替え">⋮⋮</span>
      <input class="lbl name${it.ref ? " linked" : ""}" data-k="in:${e(it.id)}" value="${e(it.name)}" placeholder="名前（何を測った？）" spellcheck="false" autocomplete="off"${linkAttrs(it, it.db)}>
      <input class="lbl unit" data-k="iu:${e(it.id)}" value="${e(it.unit)}" placeholder="—" spellcheck="false" autocomplete="off">
      ${badgeHtml(it)}
      <button class="xdel" data-act="delItem" data-id="${e(it.id)}" tabindex="-1" title="この項目を削除">×</button></div>`).join("") +
    `<button class="add" data-act="addItem"><b>＋</b>項目を追加</button>`;
  $("itemCount").textContent = state.items.length ? `${state.items.length} 項目` : "";
  $("btnBulkLink").hidden = !itemDbs().length || !state.items.length;
  if ($("bulkDlg").open) renderBulk(); // DB を読み終えたときなど
}
/* ---------- 条件の欄：帯の表。中央の列は項目名（表示だけ）。両端は「＋ 条件を追加」 ---------- */
export function renderBandTable() {
  const dims = state.order, items = state.items, sel = ui.selCond, e = esc, span = Math.max(1, items.length);
  const tall = (at, t) => `<td class="addc" rowspan="${span}"><button class="tall" data-act="addCond" data-at="${at}" title="${t}">＋ 条件を追加</button></td>`;
  const head = `<th></th>` + dims.map((d) => {
    if (d === ITEM) return `<th class="ihead" data-dim="${ITEM}" draggable="true" data-drag="dim:${ITEM}"
      title="ドラッグして、項目の段の位置（表の見出しの段の順）を変える"><span>項目</span></th>`;
    const c = condById(state, d), n = vals(c).length, id = e(c.id);
    return `<th data-dim="${id}"><div class="cpill cc${sel === c.id ? " sel" : ""}" style="--h:${c.h}" draggable="true" data-drag="dim:${id}"
        data-act="sel" data-id="${id}" data-hc="${id}" title="${e(cname(c))}：${e(vtext(c)) || "値がありません"}（クリックで編集、ドラッグで並べ替え）">
      <span class="nm">${e(cname(c))}</span>${used(state, c) || !n ? `<span class="n">${n}</span>` : `<span class="n unused">未使用</span>`}</div></th>`;
  }).join("") + `<th></th>`;
  const cells = (it, r) => dims.map((d) => {
    if (d === ITEM) return it ? `<td class="iname" data-hi="${e(it.id)}" title="クリックで項目の欄のこの行へ">${e(iname(it))}</td>`
                              : `<td class="iname empty">項目なし</td>`;
    const c = condById(state, d);
    if (!it) return `<td class="band cc" style="--h:${c.h}"><span class="bar"></span></td>`;
    const on = applies(c, it), iid = e(it.id);
    const prev = r > 0 && applies(c, items[r - 1]), next = r < items.length - 1 && applies(c, items[r + 1]);
    const label = on && !prev ? `<span class="bt">${esc(vtext(c))}</span>` : "";
    return `<td class="band cc${on ? " on" : ""}${sel === c.id ? " sel" : ""}${on && !prev ? " top" : ""}${on && !next ? " bot" : ""}" style="--h:${c.h}"
      data-band="${esc(c.id)}" data-item="${iid}"${on ? ` data-hc="${esc(c.id)}"` : ""}
      title="${on ? `${esc(iname(it))}は${esc(cname(c))}（${esc(vtext(c))}）ごとに測った。クリックで外す`
                  : `クリックで、${esc(iname(it))}を${esc(cname(c))}ごとに測ったことにする`}"><span class="bar"></span>${label}</td>`;
  }).join("");
  const rows = (items.length ? items : [null]).map((it, r) => `<tr${it ? ` data-row="${e(it.id)}"` : ""}>` +
    (r === 0 ? tall("first", "左端に条件を追加（表の見出しの一番上の段になる）") : "") + cells(it, r) +
    (r === 0 ? tall("last", "右端に条件を追加（表の見出しの一番下の段になる）") : "") + `</tr>`).join("");
  $("bands").innerHTML = `<table class="bands"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  // 帯が途中で途切れている条件（表の見出しが2か所に分かれる）
  const split = state.conds.filter((c) => items.filter((it, r) => applies(c, it) && !(r && applies(c, items[r - 1]))).length > 1);
  $("bandNote").innerHTML = (split.length ? `<div class="warnline"><span>${split.map((c) => `<b>${esc(cname(c))}</b>`).join("、")}の帯が途切れています。
    項目の欄で <span style="letter-spacing:-2px">⋮⋮</span> をドラッグして項目を並べ替えると、表の見出しもまとまります。</span></div>` : "") +
    (state.conds.length ? "" : `<div class="empty-pick">温度・時期・反復など、測った条件があれば、両端の「＋ 条件を追加」で追加します。</div>`);
  if (model) decorateBands();
}
// 選んだ条件の編集欄（名前・値の一覧・見出しの出し方）
export function renderEditor() {
  const c = ui.selCond && condById(state, ui.selCond);
  if (!c) { $("editor").innerHTML = ""; return; }
  const id = esc(c.id);
  $("editor").innerHTML = `<div class="ced cc" style="--h:${c.h}">
    <div class="top"><input data-k="cn:${id}" value="${esc(c.name)}" placeholder="条件の名前（例: 温度、反復）" spellcheck="false" autocomplete="off">
      <button class="link" data-act="sel" data-id="${id}" title="編集を閉じる（空の値は消えます） Esc">閉じる</button></div>
    <div class="lab">値</div>
    <div class="opts">` + c.values.map((v, i) => `<div class="opt"><span class="no">${i + 1}</span>
        <input data-k="cv:${id}:${esc(v.id)}" value="${esc(v.text)}" placeholder="（空の値は閉じるときに消えます）" spellcheck="false" autocomplete="off"${v.ref ? ` class="linked"` : ""}${linkAttrs(v, c.db)}>
        ${c.db && siteDb(c.db) ? (v.ref ? `<button class="dbid" data-act="unrefVal" data-id="${id}" data-v="${esc(v.id)}" tabindex="-1" title="ID を外す（値を書き換えられるようにする）">${esc(v.ref)} ✕</button>`
                                       : v.text.trim() ? `<span class="dbid miss" title="外部の DB の ID がありません（アップロードできません）">ID なし</span>` : "") : ""}
        <button data-act="delVal" data-id="${id}" data-v="${esc(v.id)}" tabindex="-1" title="この値を削除">×</button></div>`).join("") +
      `<div class="opt add"><span class="no"></span><input data-addval="${id}"${c.db && siteDb(c.db) ? ` data-dbpick="${esc(c.db)}"` : ""} placeholder="＋ 値を追加（Enter）" spellcheck="false" autocomplete="off"
        title="複数行を貼り付けると、1行ずつ追加します"></div></div>
    ${condDbs().length ? `<div class="dbrow"><span class="lab">外部の DB</span><select data-cdb="${id}" aria-label="この条件の値と連携する外部の DB"><option value="">連携しない</option>${condDbs().map((d) =>
        `<option value="${esc(d.id)}"${c.db === d.id ? " selected" : ""}${state.conds.some((x) => x !== c && x.db === d.id) ? " disabled" : ""}>${esc(d.label)}（${esc(d.id)}）</option>`).join("")}</select></div>` : ""}
    <div class="foot"><label class="check"><input type="checkbox" data-act="show" data-id="${id}"${c.show ? " checked" : ""}> 条件の名前も見出しに出す</label>
      <span class="spacer"></span><button class="link danger" data-act="delCond" data-id="${id}">この条件を削除</button></div>
    <p class="pop-note" id="cedNote"></p>
  </div>`;
  renderEditorNote();
}
export function renderEditorNote() {
  const c = ui.selCond && condById(state, ui.selCond), note = $("cedNote");
  if (!c || !note) return;
  const of = state.items.filter((it) => applies(c, it));
  const vs = vals(c), v1 = vs[0] ? vs[0].text.trim() : "値", v2 = vs[1] ? vs[1].text.trim() : "";
  const two = `「<b>${esc(v1)}</b>${v2 ? `・<b>${esc(v2)}</b>` : ""}」`;
  note.innerHTML = (c.show ? `見出しは「<b>${esc(cname(c))}</b>」の下に${two}` : `見出しは${two}だけ`) +
    `。掛けている項目：${of.length ? `<b>${of.map((i) => esc(iname(i))).join("、")}</b>` : "なし（上の帯のマスで掛けます）"}`;
}
// 条件の編集欄を切り替える。閉じた側の空の値は消し、名前も値もない条件は条件ごと消す
export function tidy(id) {
  const c = condById(state, id);
  if (!c) return;
  c.values = vals(c);
  if (!c.name.trim() && !c.values.length) { state.conds = state.conds.filter((x) => x !== c); state.order = state.order.filter((d) => d !== c.id); }
}
export function setSel(id) { if (ui.selCond && ui.selCond !== id) tidy(ui.selCond); ui.selCond = id; }
// 新しい項目は、すぐ上の項目と同じ条件・入力の種類を引き継ぐ（あとで変えられる）
export function insertItem(at, from) {
  const it = mkItem("", "", from ? colType(from) : "number", from && colType(from) === "choice" ? [...colOptions(from)] : undefined);
  if (from) for (const c of state.conds) if (c.target !== "all" && c.target.includes(from.id)) c.target.push(it.id);
  if (from?.db) it.db = from.db;
  state.items.splice(at, 0, it);
  return it;
}
export const bandOps = {
  addItem() { let it; structural(() => { it = insertItem(state.items.length, state.items[state.items.length - 1]); }, { focus: () => "in:" + it.id }); },
  insertAfter(id) {
    const i = state.items.findIndex((x) => x.id === id);
    let it;
    structural(() => { it = insertItem(i + 1, state.items[i]); }, { focus: () => "in:" + it.id });
  },
  delItem(id) {
    const it = itemById(state, id), i = state.items.indexOf(it), what = `項目「${iname(it)}」`;
    const mine = (k) => parseKey(k)?.item === id, n = dataCount(state, mine);
    if (n && !confirm(`${what}に入力済みのデータが ${n} セルあります。削除しますか？（元に戻すで復元できます）`)) return;
    structural(() => {
      state.items.splice(i, 1);
      for (const c of state.conds) if (c.target !== "all") c.target = c.target.filter((x) => x !== id);
      purge(state, mine);
    }, { focus: () => { const nb = state.items[i - 1] || state.items[i]; return nb ? "in:" + nb.id : null; } });
    deletedToast(`${what}を削除しました`);
  },
  // 新しい条件はすべての項目に掛けた状態で作る（要らない項目はマスをクリックして外す）
  addCond(at) {
    let c;
    structural(() => {
      c = { id: newId(), name: "", show: true, values: [], target: "all", h: freeHue(state) };
      state.conds.push(c);
      state.order.splice(at === "first" ? 0 : state.order.length, 0, c.id);
      setSel(c.id);
    }, { focus: () => "cn:" + c.id });
  },
  sel(id) {
    const next = ui.selCond === id ? null : id;
    structural(() => setSel(next), { history: false, focus: next ? "cn:" + next : undefined });
  },
  // 条件を消すと、先頭の値の列のデータは条件のない列に引き継ぎ、ほかの値の列のデータは消える
  delCond(id) {
    const c = condById(state, id), f = vals(c)[0], what = `条件「${cname(c)}」`;
    const n = dataCount(state, (k) => keyHas(k, id) && parseKey(k).cv[id] !== f?.id);
    if (n && !confirm(`${what}を削除すると、「${f.text.trim()}」以外の値の列に入力したデータ（${n} セル）が消えます。削除しますか？（元に戻すで復元できます）`)) return;
    structural(() => {
      if (ui.selCond === id) ui.selCond = null;
      state.conds = state.conds.filter((x) => x !== c);
      state.order = state.order.filter((d) => d !== id);
    }, { after: () => purge(state, (k) => keyHas(k, id)) });
    deletedToast(`${what}を削除しました`);
  },
  delVal(cid, vid) {
    const c = condById(state, cid), v = c.values.find((x) => x.id === vid), n = dataCount(state, (k) => keyHas(k, cid, vid));
    // 最後の1つの値を消すと、条件はどの列にも掛からなくなる。この値の列のデータは消さず、条件のない列へ移す（条件を消したときと同じ）
    const last = vals(c).length === 1 && vals(c)[0] === v;
    if (n && !last && !confirm(`値「${v.text.trim()}」の列に入力済みのデータが ${n} セルあります。削除しますか？（元に戻すで復元できます）`)) return;
    structural(() => { c.values = c.values.filter((x) => x !== v); }, { after: () => purge(state, (k) => keyHas(k, cid, vid)), focus: "addval:" + cid });
    if (n) deletedToast(`値「${v.text.trim()}」を削除しました` + (last ? `（この値の列のデータ ${n} セルは、条件のない列に移しました）` : ""));
  },
  addVals(cid, texts) {
    const c = condById(state, cid), have = new Set(vals(c).map((v) => clean(v.text)));
    const add = [...new Set(texts.map(clean).filter((t) => t && !have.has(t)))];
    if (!add.length) { if (texts.some((t) => clean(t))) toast("同じ値がすでにあります"); return; }
    // 外部の DB と連携した条件なら、DB の名前と同じ値に ID を付ける
    // 同義語は正式名称に置き換える（置き換えた結果がもうある値なら足さない）
    let syn = 0, dup = 0;
    structural(() => {
      const vs = add.map(mkVal).filter((v) => {
        if (c.db && linkByName(v, c.db, "text") === "synonym") {
          syn++;
          if (have.has(clean(v.text))) { dup++; return false; }
          have.add(clean(v.text));
        }
        return true;
      });
      c.values.push(...vs);
    }, { focus: "addval:" + cid });
    if (syn) toast(`外部の DB の同義語 ${syn} 件を、正式名称に置き換えました` + (dup ? `（${dup} 件は同じ値がすでにあるので足していません）` : ""));
  },
  show(cid, on) { structural(() => { condById(state, cid).show = on; }); },
  // 条件の値と連携する DB を変える。ID は付け直す（DB の名前と同じ値には、その ID を付ける）
  condDb(cid, db) {
    let note = "";
    structural(() => {
      const c = condById(state, cid);
      if (db) c.db = db; else delete c.db;
      for (const v of c.values) delete v.ref;
      note = linkedNote(c.values.map((v) => (db ? linkByName(v, db, "text", c.values) : false)));
    });
    if (note) toast(note, LONG_TOAST_MS);
  },
  unrefVal(cid, vid) { structural(() => { delete condById(state, cid).values.find((v) => v.id === vid).ref; }, { focus: `cv:${cid}:${vid}` }); },
  exclude(key) { structural(() => { state.excluded.push(key); }); },
  restore() { structural(() => { state.excluded = []; }); },
  editType: (id) => openTypePop(id),
};
export function setupBands() {
  // 項目の欄と条件の欄で共通の操作（どちらも項目・条件の欄の data-k で state を書き換える）
  for (const sec of [$("itemSec"), $("bandSec")]) {
    sec.addEventListener("click", (e) => {
      // 帯の表の項目名を押したら、項目の欄のその行の名前へ
      const nm = e.target.closest("td.iname[data-hi]");
      if (nm) { focusTarget("in:" + nm.dataset.hi, true); return; }
      const b = e.target.closest("[data-act]");
      if (!b || b.disabled) return;
      const { act, id } = b.dataset;
      if (act === "addCond") bandOps.addCond(b.dataset.at);
      else if (act === "show") bandOps.show(id, b.checked);
      else if (act === "delVal") bandOps.delVal(id, b.dataset.v);
      else if (act === "unrefVal") bandOps.unrefVal(id, b.dataset.v);
      else bandOps[act]?.(id);
    });
    sec.addEventListener("focusin", (e) => {
      const k = e.target.dataset.k;
      if (k && ui.kedit.k !== k) ui.kedit = { k, dirty: false };
      if (ui.focusedId) { ui.focusedId = null; decorateLists(); }
      highlightHeader();
    });
    sec.addEventListener("focusout", (e) => { setTimeout(highlightHeader); if (e.target === menu.inp) closeChoice(); });
    // 外部の DB の名前の欄：右端の ▾ の辺りを押すか、入っている欄をもう一度押すと、候補一覧を開く・閉じる
    sec.addEventListener("mousedown", (e) => { const t = e.target.closest("[data-dbpick]"); if (t) t.dataset.wasFocused = document.activeElement === t ? "1" : ""; });
    sec.addEventListener("click", (e) => {
      const t = e.target.closest("[data-dbpick]");
      if (!t) return;
      if (t.dataset.wasFocused || e.clientX > t.getBoundingClientRect().right - 26) menu.inp === t ? closeChoice() : openDbMenu(t, "");
    });
    sec.addEventListener("change", (e) => { const t = e.target.closest("[data-cdb]"); if (t) bandOps.condDb(t.dataset.cdb, t.value); });
    // 名前・単位・条件の値の入力。1つの欄の編集は1回の元に戻すで戻る
    sec.addEventListener("input", (e) => {
      const t = e.target, k = t.dataset.k;
      if (t.dataset.addval != null && t.dataset.dbpick) { openDbMenu(t, t.value); return; } // 値を追加する欄：打った文字で DB の名前を絞り込む
      if (!k) return;
      if (ui.kedit.k !== k) ui.kedit = { k, dirty: false };
      if (!ui.kedit.dirty) { pushHistory(); ui.kedit.dirty = true; }
      const [kind, id, vid] = k.split(":");
      if (kind === "in") {
        itemById(state, id).name = t.value;
        // 帯の表の中央の項目名も合わせる（入力中の欄は項目の欄にあるので、帯の表は作り直さない）
        const cell = $("bands").querySelector(`td.iname[data-hi="${CSS.escape(id)}"]`);
        if (cell) cell.textContent = iname(itemById(state, id));
      }
      else if (kind === "iu") itemById(state, id).unit = t.value;
      else if (kind === "cn") condById(state, id).name = t.value;
      else if (kind === "cv") condById(state, id).values.find((v) => v.id === vid).text = t.value;
      // 候補一覧（DB の名前）から選んだら、ID を付ける（打っている途中では付けない。打って確定したときは欄を離れたときに付ける）
      if ((kind === "in" || kind === "cv") && !e.inputType && linkFromInput(t)) return;
      if (t.closest("#editor")) renderBandTable(); // 条件の名前・値は帯の表にも出している（入力中の欄は編集欄にあるので作り直さない）
      refresh({ keepBody: true }); // 値を空にした・空の値に書き始めたときは列が変わるので、表の中身も作り直す（renderGrid が形を比べる）
      renderEditorNote();
      if (t.dataset.dbpick && e.inputType) openDbMenu(t, t.value); // 打った文字で DB の名前を絞り込む（表を描き直すと閉じるので、最後に開く）
    });
    sec.addEventListener("keydown", (e) => {
      const t = e.target;
      if (e.isComposing) return;
      // 外部の DB の名前の候補一覧：Alt+↓ で開く。開いているあいだは ↑↓ で選び、Enter・Tab で決める、Esc で閉じる
      if (t.dataset.dbpick) {
        const d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (menu.inp !== t && d === 1 && e.altKey) { e.preventDefault(); openDbMenu(t, ""); return; }
        if (menu.inp === t) {
          if (d && !e.altKey) { e.preventDefault(); setMenuOn(menu.on < 0 && d < 0 ? -1 : menu.on + d); return; }
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeChoice(); return; }
          if ((e.key === "Enter" || e.key === "Tab") && menu.on >= 0) { e.preventDefault(); pickChoice(menu.on); return; }
          closeChoice();
        }
      }
      if (e.key === "Escape" && t.closest("#editor") && ui.selCond) { e.preventDefault(); bandOps.sel(ui.selCond); return; }
      if (t.dataset.addval != null) {
        if (e.key === "Enter") { e.preventDefault(); bandOps.addVals(t.dataset.addval, [t.value]); }
        else if (e.key === "ArrowUp") { e.preventDefault(); [...$("editor").querySelectorAll(".opts input")].at(-2)?.focus(); }
        return;
      }
      const k = t.dataset.k;
      if (!k) return;
      const [kind, id] = k.split(":");
      const dir = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (kind === "in" || kind === "iu") {
        if (e.key === "Enter") { e.preventDefault(); bandOps.insertAfter(id); }
        else if (dir) {
          e.preventDefault();
          const nb = state.items[state.items.findIndex((x) => x.id === id) + dir];
          if (nb) focusTarget(kind + ":" + nb.id, true);
        }
      } else if (kind === "cn" || kind === "cv") {
        // Enter・↓ で次の値の欄へ（最後は値を追加する欄）、↑ で前の欄へ
        const ins = [...$("editor").querySelectorAll(".top input, .opts input")], i = ins.indexOf(t);
        const d = e.key === "Enter" ? 1 : dir;
        if (d) { e.preventDefault(); ins[i + d]?.focus(); }
      }
    });
    // 複数行を貼り付けたら、1行ずつ値にする
    sec.addEventListener("paste", (e) => {
      if (e.target.dataset.addval == null) return;
      const text = e.clipboardData.getData("text");
      if (!/[\r\n\t]/.test(text.trim())) return;
      e.preventDefault();
      bandOps.addVals(e.target.dataset.addval, text.split(/[\r\n\t]+/));
    });
  }

  /* 帯のマス：クリックで切り替え、縦にドラッグでまとめて塗る（1回のドラッグは1回の元に戻すで戻る） */
  {
    let paint = null;
    $("bands").addEventListener("pointerdown", (e) => {
      const td = e.target.closest("td.band");
      if (!td || !td.dataset.item || e.button !== 0) return;
      e.preventDefault();
      const c = condById(state, td.dataset.band), it = itemById(state, td.dataset.item);
      pushHistory();
      paint = { c: c.id, on: !applies(c, it) };
      setApplies(state, c, it.id, paint.on);
      renderAll();
    });
    $("bands").addEventListener("pointerover", (e) => {
      if (!paint) return;
      const td = e.target.closest("td.band");
      if (!td || td.dataset.band !== paint.c) return;
      const c = condById(state, paint.c), it = itemById(state, td.dataset.item);
      if (applies(c, it) !== paint.on) { setApplies(state, c, it.id, paint.on); renderAll(); }
    });
    document.addEventListener("pointerup", () => { paint = null; });
  }

  /* 項目の欄：⋮⋮ をドラッグして並べ替える（帯の表の行もこの順に並ぶ） */
  wireDrag($("items"), {
    target(e, dragId) {
      const row = e.target.closest(".trow");
      if (!row || row.dataset.id === dragId) return null;
      const r = row.getBoundingClientRect();
      return { el: row, id: row.dataset.id, pos: e.clientY - r.top < r.height / 2 ? "before" : "after" };
    },
    drop(id, t) {
      structural(() => {
        const it = itemById(state, id);
        state.items = state.items.filter((x) => x !== it);
        state.items.splice(state.items.findIndex((x) => x.id === t.id) + (t.pos === "after" ? 1 : 0), 0, it);
      }, { focus: "in:" + id });
    },
  });

  /* ドラッグで並べ替え：条件・項目の列（左右 ＝ 表の見出しの段の順） */
  {
    let drag = null;
    const box = $("bands");
    const clearDrop = () => box.querySelectorAll(".drop-before,.drop-after").forEach((x) => x.classList.remove("drop-before", "drop-after"));
    box.addEventListener("dragstart", (e) => {
      const src = e.target.closest?.("[data-drag]");
      if (!src) return;
      const [kind, id] = src.dataset.drag.split(":");
      drag = { kind, id };
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", id);
      (kind === "dim" ? src.closest("th") : src.closest("tr")).classList.add("dragging");
    });
    // 落とす位置は、マウスの位置にある列（条件・項目）か行（項目）で決める（帯のマスの上でもよい）
    const spot = (e) => {
      if (!drag || !box.contains(e.target)) return null;
      if (drag.kind === "dim") {
        const th = [...box.querySelectorAll("th[data-dim]")].find((x) => { const r = x.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; });
        if (!th || th.dataset.dim === drag.id) return null;
        const rc = th.getBoundingClientRect();
        return { el: th, key: th.dataset.dim, before: e.clientX < rc.left + rc.width / 2 };
      }
      const tr = [...box.querySelectorAll("tr[data-row]")].find((x) => { const r = x.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; });
      if (!tr || tr.dataset.row === drag.id) return null;
      const rc = tr.getBoundingClientRect();
      return { el: tr, key: tr.dataset.row, before: e.clientY < rc.top + rc.height / 2 };
    };
    box.addEventListener("dragover", (e) => {
      const s = spot(e);
      clearDrop();
      if (!s) return;
      e.preventDefault();
      s.el.classList.add(s.before ? "drop-before" : "drop-after");
    });
    box.addEventListener("drop", (e) => {
      const s = spot(e);
      clearDrop();
      if (!s) return;
      e.preventDefault();
      const d = drag;
      drag = null;
      structural(() => {
        if (d.kind === "dim") {
          state.order = state.order.filter((x) => x !== d.id);
          const i = state.order.indexOf(s.key);
          state.order.splice(s.before ? i : i + 1, 0, d.id);
        } else {
          const it = itemById(state, d.id);
          state.items = state.items.filter((x) => x !== it);
          const i = state.items.findIndex((x) => x.id === s.key);
          state.items.splice(s.before ? i : i + 1, 0, it);
        }
      });
    });
    box.addEventListener("dragend", () => { drag = null; clearDrop(); box.querySelectorAll(".dragging").forEach((x) => x.classList.remove("dragging")); });
  }

  /* 条件・項目にマウスを乗せると、表の見出しの該当箇所を光らせる */
  {
    let litKey = null;
    const light = (key) => {
      if (key === litKey) return;
      litKey = key;
      $("grid").querySelectorAll("th.lit").forEach((x) => x.classList.remove("lit"));
      if (!key) return;
      const id = CSS.escape(key.slice(2));
      $("grid").querySelectorAll(key[0] === "c" ? `thead th[data-c="${id}"]` : `thead th[data-i="${id}"]`).forEach((x) => x.classList.add("lit"));
    };
    // 項目は、項目の欄の行と帯の表の項目名を一緒に光らせる（同じ項目が2か所に並ぶので、対応が分かるように）
    let linked = null;
    const link = (id) => {
      if (id === linked) return;
      document.querySelectorAll("aside .link").forEach((x) => x.classList.remove("link"));
      linked = id;
      if (!id) return;
      const q = CSS.escape(id);
      document.querySelectorAll(`#items .trow[data-id="${q}"], #bands td.iname[data-hi="${q}"]`).forEach((x) => x.classList.add("link"));
    };
    $("bands").addEventListener("mouseover", (e) => {
      const h = e.target.closest("[data-hc],[data-hi]");
      light(h ? (h.dataset.hc ? "c:" + h.dataset.hc : "i:" + h.dataset.hi) : null);
      link(h?.dataset.hi || null);
    });
    $("bands").addEventListener("mouseleave", () => { light(null); link(null); });
    $("items").addEventListener("mouseover", (e) => {
      const id = e.target.closest(".trow")?.dataset.id || null;
      light(id ? "i:" + id : null);
      link(id);
    });
    $("items").addEventListener("mouseleave", () => { light(null); link(null); });
  }
}
