/*
 * Warp Lab の画面：フォーム（表の構造から作る入力画面。対象の一覧と入力枠）。
 */
import { NA, disp, iname, isEmpty, isNA } from "../../shared/long.js";
import { $, LONG_TOAST_MS, esc, toast } from "../../shared/ui/dom.js";
import { cellIssue, clean, colOptions, colType, fixMsg, isAttrCol, isDateType } from "../model/values.js";
import { ITEM, cname } from "../model/table.js";
import { model, pushHistory, state, undo } from "./core.js";
import { closeChoice, closeTypePop } from "./typepop.js";
import { fitInputType, halfWidthCell, inputAt, setValue } from "./grid.js";
import { renderLong } from "./longview.js";
import { refresh, scheduleSave } from "./render.js";
import { savePrefs } from "./toolbar.js";

/* ---------- フォーム（表の構造から作る入力画面） ----------
 * 入力枠（①②③）に対象（行）を開き、1件ずつ入力する。データは表と同じ state.rows に書く（フォーム用のデータは持たない）。
 * 入力枠には対象の ID（左側の行属性をつないだ文字列）を覚えておく。ID が変わる・重複するなどで見つからなくなった枠は空きに戻す。
 * 入力枠は入るだけ横に並べ（1つの最小幅 FORM_MIN_W）、入りきらないときは上の切り替え（番号）で移る。
 */
export const SLOT_N = 3, SLOT_HUES = [265, 165, 335], FORM_MIN_W = 340, CHOICE_BUTTONS_MAX = 4, LONG_PRESS_MS = 600;
export const isPhone = () => matchMedia("(max-width: 760px)").matches;
// 画面だけが覚えていること（設定としてブラウザに残す）
export const fm = { mode: "table", tab: "grid", inputMode: "table", slots: [null, null, null], cur: 0, fit: 1, q: "", onlyTodo: false, show: null, menuOpen: false, dirtyKey: null };
export const slotStyle = (n) => `--sh:${SLOT_HUES[n]}`;
export const snoHtml = (n, on) => `<span class="sno sl${on ? "" : " off"}" style="${slotStyle(n)}">${n + 1}</span>`;
export function targetOf(id) {
  if (id == null || !model) return null;
  if (!model.targetMap) model.targetMap = new Map(model.targets.map((t) => [t.key, t]));
  return model.targetMap.get(id) || null;
}
export function rowStats(ri) {
  const r = state.rows[ri], s = { v: 0, na: 0, todo: 0, tot: model.measures.length };
  for (const c of model.measures) { const x = r[c.id]; if (isEmpty(x)) s.todo++; else if (isNA(x)) s.na++; else s.v++; }
  return s;
}
// ID の表示：行属性ごとに区切る（幅が足りないときは前の行属性から縮める）
export const joinId = (parts) => `<span class="idp">${parts.map((p) => `<span class="pt">${p}</span>`).join('<span class="pipe">|</span>')}</span>`;
/* 部分一致：空白で区切った語をすべて含む ID。大文字と小文字、全角と半角は区別しない。一致した文字の位置を返す */
export const normText = (s) => s.normalize("NFKC").toLowerCase();
export function matchId(id, q) {
  const chars = [...id], map = [];
  let norm = "";
  chars.forEach((ch, i) => { const n = normText(ch); norm += n; for (let k = 0; k < n.length; k++) map.push(i); });
  const mark = new Array(chars.length).fill(false);
  for (const t of normText(q).split(/\s+/).filter(Boolean)) {
    const i = norm.indexOf(t);
    if (i < 0) return null;
    for (let k = i; k < i + t.length; k++) mark[map[k]] = true;
  }
  return mark;
}
// 表示する行属性（show の添字）だけを、一致した文字に印を付けて並べる
export function idPartsHtml(t, show, mark) {
  let off = 0;
  const out = [];
  t.parts.forEach((p, i) => {
    const cs = [...p];
    if (show.includes(i)) {
      let h = "", on = false;
      cs.forEach((ch, k) => {
        const m = !!mark?.[off + k];
        if (m !== on) { h += m ? "<mark>" : "</mark>"; on = m; }
        h += esc(ch);
      });
      out.push(h + (on ? "</mark>" : ""));
    }
    off += cs.length + 3; // 「 | 」の分
  });
  return joinId(out);
}
/* 一覧に表示する行属性。選んだもの（fm.show。未設定ならすべて）から、すべての行で同じ値の行属性（試験の年度など）を自動で外す */
export function displayIdx() {
  const L = model.leftAttrs, ts = model.targets, all = L.map((_, i) => i);
  const konst = ts.length ? all.filter((i) => ts.every((t) => t.parts[i] === ts[0].parts[i])) : [];
  const chosen = fm.show ? all.filter((i) => fm.show.includes(L[i].id)) : all;
  let eff = chosen.filter((i) => !konst.includes(i));
  if (!eff.length) eff = all.filter((i) => !konst.includes(i));
  if (!eff.length) eff = [L.length - 1];
  return { konst, chosen, eff };
}
// 入力枠の見出しに大きく出す行属性：開いている枠どうしで値が異なるもの（枠が1つだけ・違いがないときは、一覧に表示する行属性）
export function bigIdx() {
  const open = fm.slots.map(targetOf).filter(Boolean), L = model.leftAttrs.length;
  const idx = [...Array(L).keys()].filter((i) => open.some((t) => t.parts[i] !== open[0].parts[i]));
  return idx.length ? idx : displayIdx().eff;
}
// 区切り：表で項目より上にある条件（state.order で ITEM より前）の組み合わせ。項目より下の条件はラベルに添える
export function formLayout() {
  const ii = state.order.indexOf(ITEM), pos = (c) => state.order.indexOf(c.id);
  const above = model.condCols.filter((c) => pos(c) < ii), below = model.condCols.filter((c) => pos(c) > ii);
  const secs = [];
  for (const col of model.measures) {
    const path = above.filter((c) => col.cv[c.id]).map((c) => [c, col.cv[c.id]]);
    const key = path.map(([c, v]) => c.id + ":" + v.id).join(",");
    let s = secs.at(-1);
    if (!s || s.key !== key) secs.push(s = { key, path, cols: [] });
    s.cols.push(col);
  }
  return { secs, below };
}
// 入るだけ横に並べる。入力中の枠は必ず含める
export function shownSlots() {
  const cand = [...Array(SLOT_N).keys()].filter((i) => fm.slots[i] || i === fm.cur);
  if (cand.length <= fm.fit) return cand;
  return [...cand.filter((i) => i !== fm.cur).slice(0, fm.fit - 1), fm.cur].sort();
}
export function fieldHtml(col, ri, n, below) {
  const e = esc, isAttr = isAttrCol(col), v = state.rows[ri][col.id], t = colType(col), na = isNA(v), k = e(col.id);
  const issue = !na && cellIssue(col, v);
  const nm = isAttr ? (col.label.trim() || "（行属性）") : iname(col.item);
  const subs = isAttr ? [] : below.filter((c) => col.cv[c.id]).map((c) => (c.show ? cname(c) + " " : "") + col.cv[c.id].text.trim());
  const unit = isAttr ? "空白可" : col.item.unit.trim();
  const opts = colOptions(col), data = `data-slot="${n}" data-k="${k}"`;
  let inp;
  if (t === "choice" && opts.length && opts.length <= CHOICE_BUTTONS_MAX) {
    inp = `<div class="fm-choice${na ? " na" : ""}">` + opts.map((o) =>
      `<button class="${o === v ? "on" : ""}" data-pick="${e(o)}" ${data}${na ? " disabled" : ""} aria-pressed="${o === v}">${e(o)}</button>`).join("") + `</div>`;
  } else if (t === "choice") {
    inp = `<select ${data} class="${issue ? "err" : ""}"${na ? " disabled" : ""}><option value="">${na ? "NA" : "—"}</option>` +
      (v && !na && !opts.includes(v) ? `<option selected>${e(v)}</option>` : "") +
      opts.map((o) => `<option${o === v ? " selected" : ""}>${e(o)}</option>`).join("") + `</select>`;
  } else {
    const typ = na || issue || !isDateType(t) ? "text" : t === "date" ? "date" : "datetime-local";
    inp = `<input ${data} type="${typ}" class="${t === "number" ? "num" : ""}${na ? " na" : ""}${issue ? " err" : ""}" value="${e(disp(v))}"` +
      `${na ? " disabled" : ""}${t === "number" ? ' inputmode="decimal"' : ""} autocomplete="off" spellcheck="false" aria-label="${e([nm, ...subs].join(" "))}">`;
  }
  return `<div class="fm-f${!isAttr && isEmpty(v) ? " todo" : ""}"><div class="fm-lab"><span class="nm">${e(nm)}</span>` +
    subs.map((s) => `<span class="sub">${e(s)}</span>`).join("") + (unit ? `<span class="u">${e(unit)}</span>` : "") + `</div>` +
    `<div class="fm-in">${inp}</div>` +
    (isAttr ? "" : `<button class="fm-na${na ? " on" : ""}" data-na="${k}" data-slot="${n}" aria-pressed="${na}" title="${na ? "欠測（NA）を解除する" : "欠測（NA）にする"}">NA</button>`) +
    `<div class="fm-msg">${issue ? e(issue) : ""}</div></div>`;
}
export const progHtml = (s) => `<span class="fm-meter"><i class="m-v" style="width:${s.tot ? s.v / s.tot * 100 : 0}%"></i><i class="m-na" style="width:${s.tot ? s.na / s.tot * 100 : 0}%"></i></span>` +
  `<span>入力済み ${s.v} ・ NA ${s.na} ・ ${s.todo ? `<span class="todo">未入力 ${s.todo}</span>` : "未入力 0"} ／ ${s.tot}</span>`;
export function secStatHtml(ri, cols, n, si) {
  const todo = cols.filter((c) => isEmpty(state.rows[ri][c.id])).length;
  return todo ? `<span class="n todo">未入力 ${todo}</span><button class="link" data-secna="${si}" data-slot="${n}" title="この区切りの未入力をすべて欠測（NA）にする">すべて NA</button>`
              : `<span class="n">✓</span>`;
}
export function paneHtml(n) {
  const e = esc, t = targetOf(fm.slots[n]), cur = n === fm.cur;
  const open = `<div class="fm-pane sl${cur ? " cur" : ""}" data-pane="${n}" style="${slotStyle(n)}"><div class="fm-phead" data-focuspane="${n}">${snoHtml(n, cur)}`;
  if (!t) return open + `<div class="fm-ids"><span class="empty-id">空き</span></div></div>` +
    `<div class="fm-body"><div class="fm-pick"><button class="link" data-pickfor="${n}">＋ 対象を選ぶ</button>サイドバーの一覧から選びます</div></div></div>`;
  const big = bigIdx().map((i) => e(t.parts[i])), s = rowStats(t.ri), list = model.targets;
  let h = open + `<div class="fm-ids" title="${e(t.id)}"><div class="fm-rid">${joinId(big)}</div><div class="fm-full">${joinId(t.parts.map(e))}</div></div>` +
    `<button class="xdel" data-close="${n}" title="この入力枠を閉じる">×</button></div>` +
    `<div class="fm-body" data-body="${n}"><div class="fm-top">` +
    `<div class="fm-nav"><button class="link" data-step="-1" data-slot="${n}">‹ 前へ</button><span class="pos">${list.indexOf(t) + 1} / ${list.length}</span>` +
    `<button class="link" data-step="1" data-slot="${n}">次へ ›</button></div>` +
    `<div class="fm-progress" data-prog>${progHtml(s)}</div>` +
    `<div class="fm-actions"><button class="link" data-nexttodo="${n}">↓ 次の未入力へ</button><button class="link" data-allna="${n}">この対象の未入力をすべて NA</button></div></div>`;
  const { secs, below } = formLayout();
  secs.forEach((sec, si) => {
    const path = sec.path.length ? sec.path.map(([c, v]) => `<span class="c cc" style="--h:${c.h}">${c.show ? `<em>${e(cname(c))}</em>` : ""}${e(v.text.trim())}</span>`).join("")
                                 : `<span class="plain">共通</span>`;
    h += `<div class="fm-block" data-sec="${si}"><div class="fm-sec"><span class="path">${path}</span><span class="fm-secstat">${secStatHtml(t.ri, sec.cols, n, si)}</span></div>` +
      `<div class="fm-fields">${sec.cols.map((c) => fieldHtml(c, t.ri, n, below)).join("")}</div></div>`;
  });
  // 右側の行属性は表の右端にあるので、フォームでも一番下に置く（表と入力の順番をそろえる）
  if (model.rightAttrs.length) h += `<div class="fm-block"><div class="fm-sec"><span class="path"><span class="plain">対象について</span></span><span class="n">右側の行属性</span></div>` +
    `<div class="fm-fields">${model.rightAttrs.map((a) => fieldHtml(a, t.ri, n, below)).join("")}</div></div>`;
  return h + `<div class="fm-foot"><button data-step="-1" data-slot="${n}">‹ 前の対象</button><button class="primary" data-step="1" data-slot="${n}">次の対象 ›</button></div></div></div>`;
}
export function switcherHtml(shown) {
  return `<div class="fm-slots">` + [...Array(SLOT_N).keys()].map((i) => {
    const t = targetOf(fm.slots[i]), on = i === fm.cur;
    const cls = `fm-slot sl${on ? " cur" : ""}${shown.includes(i) ? " shown" : ""}${t ? "" : " open-empty"}`;
    const s = t && rowStats(t.ri);
    return `<button class="${cls}" style="${slotStyle(i)}" data-slotsel="${i}" title="${t ? esc(t.id) + "（長押しで閉じる）" : "空き：押して対象を選ぶ"}">${snoHtml(i, on)}` +
      (t ? (s.todo ? `<span class="badge todo">${s.todo}</span>` : `<span class="badge done">✓</span>`) : "＋ 選ぶ") + `</button>`;
  }).join("") + `</div>`;
}
export function renderFormMain() {
  const v = $("formView"), w = v.clientWidth;
  if (w) fm.fit = Math.max(1, Math.min(SLOT_N, Math.floor(w / FORM_MIN_W)));
  if (!model.leftAttrs.length) {
    v.innerHTML = `<div class="fm-notice">フォームでは、左側の行属性（ID）で対象を見分けます。<br>表の画面で、表の左端に行属性を1つ以上置いてください。<br><button class="link" data-gotable>表の画面へ</button></div>`;
    return;
  }
  if (!model.measures.length) {
    v.innerHTML = `<div class="fm-notice">入力する項目がありません。<br>表の画面で、項目を追加してください。<br><button class="link" data-gotable>表の画面へ</button></div>`;
    return;
  }
  const shown = shownSlots();
  v.innerHTML = (shown.length < SLOT_N ? switcherHtml(shown) : "") + `<div class="fm-panes">${shown.map(paneHtml).join("")}</div>`;
}
export function renderTargets() {
  const L = model.leftAttrs, ts = model.targets, e = esc, { konst, chosen, eff } = displayIdx();
  $("tgCount").textContent = `${ts.length} 行`;
  $("tgLead").textContent = L.length ? `ID は左側の行属性（${L.map((a) => a.label.trim() || "（空）").join(" | ")}）。行は表の画面で足します`
                                     : "左側に行属性がないため、対象を選べません。表の画面で、表の左端に行属性を置いてください";
  $("tgInto").innerHTML = L.length && !targetOf(fm.slots[fm.cur]) ? `<div class="tg-into">${snoHtml(fm.cur, true)}に入れる対象を選んでください</div>` : "";
  const sum = eff.length === L.length - konst.length ? "すべて" : eff.map((i) => L[i].label.trim() || "（空）").join("・");
  $("tgMenu").innerHTML = L.length < 2 ? "" :
    `<button class="dm-head" data-dm aria-expanded="${fm.menuOpen}"><span>表示する行属性</span><span class="sum">${e(sum)}</span><span class="chev"></span></button>` +
    (!fm.menuOpen ? "" : `<div class="dm-body">` + L.map((a, i) => {
      const on = chosen.includes(i), nm = e(a.label.trim() || "（空）");
      if (konst.includes(i)) return `<label class="check auto" title="すべての行で同じ値なので表示しません"><input type="checkbox" disabled${on ? " checked" : ""}>${nm}` +
        `<em>すべての行で「${e(ts[0].parts[i])}」のため表示しません</em></label>`;
      const last = on && eff.length === 1 && eff[0] === i;
      return `<label class="check"${last ? ' title="1つ以上は表示します"' : ""}><input type="checkbox" data-showattr="${e(a.id)}"${on ? " checked" : ""}${last ? " disabled" : ""}>${nm}</label>`;
    }).join("") + `<p class="dm-note">表示だけを変えます。ID と検索には、左側の行属性すべてを使います</p></div>`);
  const openBy = new Map(fm.slots.map((id, i) => [id, i]).filter(([id]) => targetOf(id)));
  const q = fm.q.trim(), out = [];
  for (const t of ts) {
    const mark = q ? matchId(t.id, q) : null;
    if (q && !mark) continue;
    const s = rowStats(t.ri);
    if (fm.onlyTodo && !s.todo) continue;
    const n = openBy.get(t.key);
    out.push(`<button class="tg-row${n != null ? " sl" : ""}${n === fm.cur ? " cur" : ""}" data-target="${e(t.key)}"${n != null ? ` style="${slotStyle(n)}"` : ""} title="${e(t.id)}">` +
      `<span class="id">${idPartsHtml(t, eff, mark)}</span>${n != null ? snoHtml(n, n === fm.cur) : ""}` +
      (s.todo ? `<span class="badge todo">未入力 ${s.todo}</span>` : `<span class="badge done">✓</span>`) + `</button>`);
  }
  $("tgList").innerHTML = out.join("") ||
    `<div class="tg-none">${ts.length ? "当てはまる対象がありません" : "選べる対象がありません。表の画面で行を足し、左側の行属性を入れてください"}</div>`;
  $("tgHits").textContent = `${out.length} 件`;
  $("tgClear").hidden = !fm.q;
  $("tgFoot").hidden = !model.invalidRows || !L.length;
  $("tgFoot").innerHTML = `<span class="warn" title="ID（左側の行属性）が空・重複している、または NA の行">⚠ 選べない行 ${model.invalidRows}</span><button class="link" data-fixtable>表で直す</button>`;
}
// 作り直しても、入力中の欄・スクロールの位置を保つ
export function renderForm({ refocus, top } = {}) {
  if (fm.mode !== "form" || !model) return;
  fm.slots = fm.slots.map((id) => targetOf(id) ? id : null);
  const a = document.activeElement, v = $("formView");
  const keep = refocus || (v.contains(a) && a.dataset.slot != null ? { slot: a.dataset.slot, k: a.dataset.k, na: a.dataset.na, pick: a.dataset.pick } : null);
  const scroll = Object.fromEntries([...v.querySelectorAll("[data-body]")].map((b) => [b.dataset.body, b.scrollTop]));
  renderTargets();
  renderFormMain();
  for (const b of v.querySelectorAll("[data-body]")) if (+b.dataset.body !== top) b.scrollTop = scroll[b.dataset.body] ?? 0;
  if (!keep) return;
  const q = (s) => v.querySelector(s);
  const sl = `[data-slot="${keep.slot}"]`, cssEsc = CSS.escape;
  const x = (keep.na && q(`[data-na="${cssEsc(keep.na)}"]${sl}`)) || (keep.pick && q(`[data-pick="${cssEsc(keep.pick)}"][data-k="${cssEsc(keep.k)}"]${sl}`)) ||
            (keep.k && q(`[data-k="${cssEsc(keep.k)}"]${sl}:not(:disabled)`)) || (keep.k && q(`[data-na="${cssEsc(keep.k)}"]${sl}`));
  x?.focus({ preventScroll: true });
}
export const paneEl = (n) => $("formView").querySelector(`[data-pane="${n}"]`);
// 値を変えたあとの軽い更新（入力中の欄を作り直さない）：欄の状態・進み具合・区切りの数・一覧の数
export function formTouched(inp, n) {
  const t = targetOf(fm.slots[n]), col = model.colMap.get(inp.dataset.k);
  if (!t || !col) return;
  const v = state.rows[t.ri][col.id], issue = !isNA(v) && cellIssue(col, v), f = inp.closest(".fm-f");
  f.classList.toggle("todo", !isAttrCol(col) && isEmpty(v));
  inp.classList.toggle("err", !!issue);
  f.querySelector(".fm-msg").textContent = issue || "";
  const p = paneEl(n);
  p.querySelector("[data-prog]").innerHTML = progHtml(rowStats(t.ri));
  const { secs } = formLayout();
  p.querySelectorAll("[data-sec]").forEach((b) => { const si = +b.dataset.sec; b.querySelector(".fm-secstat").innerHTML = secStatHtml(t.ri, secs[si].cols, n, si); });
  const sw = $("formView").querySelector(".fm-slots");
  if (sw) sw.outerHTML = switcherHtml(shownSlots());
  renderTargets();
  scheduleSave();
}
export function markCur() {
  document.querySelectorAll("#formView [data-pane]").forEach((p) => {
    const on = +p.dataset.pane === fm.cur;
    p.classList.toggle("cur", on);
    p.querySelector(".fm-phead .sno").classList.toggle("off", !on);
  });
  const sw = $("formView").querySelector(".fm-slots");
  if (sw) sw.outerHTML = switcherHtml(shownSlots());
  renderTargets();
  savePrefs();
}
export function focusField(f) {
  const x = f.querySelector("input:not(:disabled), select:not(:disabled), .fm-choice button.on:not(:disabled), .fm-choice button:not(:disabled)");
  if (!x) return false;
  x.focus();
  x.scrollIntoView({ block: "nearest" });
  return true;
}
export function focusFirstTodo(n) {
  const p = paneEl(n);
  if (!p) return;
  const f = p.querySelector(".fm-f.todo") || p.querySelector(".fm-f");
  if (f) { focusField(f); f.scrollIntoView({ block: "center" }); }
}
export function openTargetPicker() {
  if (document.body.classList.contains("side-closed")) { document.body.classList.remove("side-closed"); savePrefs(); }
  if (!isPhone()) $("tgQuery").focus();
}
export function chooseTarget(id) {
  const j = fm.slots.indexOf(id);
  if (j >= 0) fm.cur = j; else fm.slots[fm.cur] = id;
  if (isPhone()) closeSide();
  renderForm({ top: fm.cur });
  savePrefs();
  if (j < 0 && !isPhone()) focusFirstTodo(fm.cur);
}
export function selectSlot(i) {
  fm.cur = i;
  renderForm();
  savePrefs();
  if (!targetOf(fm.slots[i])) openTargetPicker();
}
export function closeSlot(n) {
  fm.slots[n] = null;
  if (fm.cur === n) { const o = fm.slots.findIndex((id) => targetOf(id)); if (o >= 0) fm.cur = o; }
  renderForm();
  savePrefs();
}
// 前後の対象へ（ほかの枠で開いている対象は飛ばす）。移れたら true
export function stepTarget(n, d) {
  const list = model.targets, t = targetOf(fm.slots[n]);
  if (!t) return false;
  const others = new Set(fm.slots.filter((x, k) => x && k !== n));
  let i = list.indexOf(t);
  do { i += d; } while (i >= 0 && i < list.length && others.has(list[i].key));
  if (i < 0 || i >= list.length) { toast(d > 0 ? "最後の対象です" : "最初の対象です"); return false; }
  fm.slots[n] = list[i].key;
  fm.cur = n;
  renderForm({ top: n });
  const b = paneEl(n)?.querySelector("[data-body]");
  if (b) b.scrollTop = 0;
  savePrefs();
  return true;
}
export function nextTodo(n) {
  const p = paneEl(n);
  if (!p) return;
  const fs = [...p.querySelectorAll(".fm-f")], at = fs.indexOf(document.activeElement?.closest?.(".fm-f"));
  const todo = fs.filter((f, i) => f.classList.contains("todo") && i > at)[0] || p.querySelector(".fm-f.todo");
  if (!todo) { toast("未入力はありません"); return; }
  focusField(todo);
  todo.scrollIntoView({ block: "center" });
}
// 未入力の欄だけを欠測にする（入力済みの値は残す）。si を省くと、その対象のすべての未入力
export function bulkNA(n, si) {
  const t = targetOf(fm.slots[n]);
  if (!t) return;
  const cols = si == null ? model.measures : formLayout().secs[si].cols, r = state.rows[t.ri];
  const todo = cols.filter((c) => isEmpty(r[c.id]));
  if (!todo.length) return;
  pushHistory();
  for (const c of todo) r[c.id] = NA;
  renderForm();
  scheduleSave();
  toast(`未入力 ${todo.length} 件を NA にしました`, LONG_TOAST_MS, { label: "元に戻す（Ctrl+Z）", run: undo });
}
export function toggleNA(n, k) {
  const t = targetOf(fm.slots[n]);
  if (!t) return;
  const r = state.rows[t.ri], was = isNA(r[k]);
  if (!was && !isEmpty(r[k]) && !confirm(`入力済みの値「${r[k]}」を欠測（NA）に置き換えますか？`)) return;
  pushHistory();
  if (was) delete r[k]; else r[k] = NA;
  fm.dirtyKey = null;
  renderForm({ refocus: was ? { slot: String(n), k } : { slot: String(n), na: k } });
  scheduleSave();
}
export function pickChoiceForm(b) {
  const n = +b.dataset.slot, t = targetOf(fm.slots[n]), k = b.dataset.k;
  if (!t) return;
  const r = state.rows[t.ri];
  pushHistory();
  if (r[k] === b.dataset.pick) delete r[k]; else r[k] = b.dataset.pick; // 選んでいるものをもう一度押すと未入力に戻す
  fm.dirtyKey = null;
  renderForm({ refocus: { slot: String(n), k, pick: b.dataset.pick } });
  scheduleSave();
}
// 画面は「入力・集計・グラフ」の3つ。入力の画面の中で、表（fm.mode "table"）とフォーム（"form"）を切り替える
export function syncModeUi() {
  const group = fm.mode === "table" || fm.mode === "form" ? "input" : fm.mode;
  document.querySelectorAll(".modeseg button").forEach((b) => { const on = b.dataset.mode === group; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  const cur = fm.mode === "form" ? "form" : fm.tab;
  document.querySelectorAll("#inputBar [data-itab]").forEach((b) => { const on = b.dataset.itab === cur; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  document.body.classList.toggle("itab-long", longShown());
  $("tab-grid").hidden = fm.tab !== "grid";
  $("tab-long").hidden = fm.tab !== "long";
}
// 縦持ちで確認のタブを表示しているか（ほかの画面にいるときは描かない）
export const longShown = () => fm.mode === "table" && fm.tab === "long";
// 入力の画面の中のタブ（grid：表で入力・form：フォームで入力・long：縦持ちで確認）を開く
export function openInput(tab) {
  if (tab === "form") { setMode("form"); return; }
  fm.tab = tab;
  if (fm.mode === "table") { syncModeUi(); if (tab === "long") renderLong(); }
  else setMode("table"); // refresh で表（と縦持ちのタブ）を描く
}
export function setMode(m) {
  if (fm.mode === m) return;
  fm.mode = m;
  if (m === "table" || m === "form") fm.inputMode = m; // 「入力」に戻ったとき、前に使っていた方を開く
  document.body.classList.toggle("mode-form", m === "form");
  document.body.classList.toggle("mode-stats", m === "stats");
  document.body.classList.toggle("mode-graph", m === "graph");
  closeMenus();
  syncModeUi();
  closeTypePop();
  closeChoice();
  if (isPhone()) closeSide();
  // 初めてフォームを開いたときは、未入力のある最初の対象を開いておく
  if (m === "form" && !fm.slots.some((id) => targetOf(id))) {
    const t = model.targets.find((x) => rowStats(x.ri).todo) || model.targets[0];
    if (t) fm.slots[fm.cur] = t.key;
  }
  refresh();
  savePrefs();
}
export function closeSide() { document.body.classList.add("side-closed"); savePrefs(); }
export function gotoFirstIdIssue() {
  openInput("grid");
  const k = model.attrCellErr.keys().next().value;
  if (!k) return;
  const [ri, aid] = k.split("|"), inp = inputAt(+ri, model.columns.findIndex((c) => c.id === aid));
  inp?.focus();
  inp?.scrollIntoView({ block: "center", inline: "nearest" });
}
export function setupForm() {
  document.querySelectorAll(".modeseg button").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode === "input" ? fm.inputMode : b.dataset.mode)));
  document.querySelectorAll("#inputBar [data-itab]").forEach((b) => b.addEventListener("click", () => openInput(b.dataset.itab)));
  for (const b of menuBtns) {
    b.addEventListener("click", () => {
      const open = menuOf(b).hidden;
      closeMenus(b);
      menuOf(b).hidden = !open;
      b.setAttribute("aria-expanded", String(open));
    });
    menuOf(b).addEventListener("click", (e) => { if (e.target.closest("button, label")) closeMenus(); });
  }
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".hmenu")) closeMenus(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const b = menuBtns.find((x) => !menuOf(x).hidden);
    if (b) { closeMenus(); b.focus(); }
  });
  {
    const v = $("formView");
    let longPressed = false, lpTimer = null, swipe = null;
    v.addEventListener("click", (e) => {
      const b = e.target.closest("button, .fm-phead");
      if (!b || b.disabled) return;
      const d = b.dataset;
      if (d.gotable != null) openInput("grid");
      else if (d.slotsel != null) { if (longPressed) longPressed = false; else selectSlot(+d.slotsel); }
      else if (d.close != null) closeSlot(+d.close);
      else if (d.pickfor != null) { fm.cur = +d.pickfor; renderForm(); openTargetPicker(); }
      else if (d.step != null) stepTarget(+d.slot, +d.step);
      else if (d.nexttodo != null) nextTodo(+d.nexttodo);
      else if (d.allna != null) bulkNA(+d.allna);
      else if (d.secna != null) bulkNA(+d.slot, +d.secna);
      else if (d.na != null) toggleNA(+d.slot, d.na);
      else if (d.pick != null) pickChoiceForm(b);
      else if (d.focuspane != null && +d.focuspane !== fm.cur) { fm.cur = +d.focuspane; markCur(); }
    });
    v.addEventListener("focusin", (e) => {
      const p = e.target.closest("[data-pane]");
      if (!p) return;
      fm.dirtyKey = null;
      if (+p.dataset.pane !== fm.cur) { fm.cur = +p.dataset.pane; markCur(); }
      if (e.target.matches("input") && e.target.type === "text") e.target.select();
    });
    // 入力：1つの欄の編集は1回の元に戻すで戻る
    v.addEventListener("input", (e) => {
      const inp = e.target;
      if (!inp.matches("input[data-k]")) return;
      const n = +inp.dataset.slot, t = targetOf(fm.slots[n]), col = model.colMap.get(inp.dataset.k);
      if (!t || !col) return;
      if (colType(col) === "number" && !e.isComposing) halfWidthCell(inp);
      const key = n + "|" + col.id;
      if (fm.dirtyKey !== key) { pushHistory(); fm.dirtyKey = key; }
      setValue(t.ri, col, inp.value);
      // 数値・日付の欄で「NA」と打ったら欠測にする
      if (isNA(state.rows[t.ri][col.id])) { renderForm({ refocus: { slot: String(n), na: col.id } }); scheduleSave(); return; }
      formTouched(inp, n);
    });
    v.addEventListener("compositionend", (e) => {
      const inp = e.target;
      if (!inp.matches("input.num[data-k]") || !halfWidthCell(inp)) return;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // 選択肢（5つ以上）は一覧から選ぶ。欄を離れたときは前後の空白を取り除き、表記を整える
    v.addEventListener("change", (e) => {
      const x = e.target, n = +x.dataset.slot, t = targetOf(fm.slots[n]), col = model.colMap.get(x.dataset.k);
      if (!t || !col) return;
      if (x.matches("select")) {
        pushHistory();
        setValue(t.ri, col, x.value);
        fm.dirtyKey = null;
        x.classList.remove("err");
        formTouched(x, n);
        return;
      }
      const v0 = state.rows[t.ri][col.id];
      if (typeof v0 === "string" && clean(v0) !== v0) { setValue(t.ri, col, clean(v0)); toast(fixMsg([v0])); }
      x.value = disp(state.rows[t.ri][col.id]);
      if (isDateType(colType(col))) fitInputType(x, col);
      formTouched(x, n);
    });
    // Enter で次の欄へ。最後の欄では次の対象へ
    v.addEventListener("keydown", (e) => {
      const x = e.target;
      if (e.key !== "Enter" || e.isComposing || x.matches("button") || !x.closest(".fm-f")) return;
      e.preventDefault();
      const p = x.closest("[data-pane]"), fs = [...p.querySelectorAll(".fm-f")], i = fs.indexOf(x.closest(".fm-f"));
      for (let j = i + 1; j < fs.length; j++) if (focusField(fs[j])) return;
      const n = +p.dataset.pane;
      if (stepTarget(n, 1)) { const f = paneEl(n)?.querySelector(".fm-f"); if (f) focusField(f); }
    });
    // スマホ：切り替えの長押しで入力枠を閉じる。左右のスワイプで入力枠を移る（画面の端から始めるスワイプは除く）
    v.addEventListener("pointerdown", (e) => {
      const b = e.target.closest("[data-slotsel]");
      if (!b) return;
      longPressed = false;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => {
        const i = +b.dataset.slotsel;
        if (!targetOf(fm.slots[i])) return;
        longPressed = true;
        closeSlot(i);
        toast(`入力枠 ${i + 1} を閉じました`);
      }, LONG_PRESS_MS);
    });
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) v.addEventListener(ev, () => clearTimeout(lpTimer));
    v.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-slotsel]")) e.preventDefault(); });
    v.addEventListener("touchstart", (e) => {
      const p = e.touches[0];
      swipe = e.touches.length === 1 && e.target.closest(".fm-panes") && p.clientX > 24 && p.clientX < innerWidth - 24 ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
    }, { passive: true });
    v.addEventListener("touchend", (e) => {
      const s = swipe;
      swipe = null;
      if (!s || shownSlots().length >= SLOT_N) return;
      const p = e.changedTouches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
      if (Date.now() - s.t > 600 || Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      fm.cur = (fm.cur + (dx < 0 ? 1 : -1) + SLOT_N) % SLOT_N;
      renderForm();
      savePrefs();
    });
    new ResizeObserver(() => {
      const w = v.clientWidth;
      if (!w) return;
      const f = Math.max(1, Math.min(SLOT_N, Math.floor(w / FORM_MIN_W)));
      if (f !== fm.fit) { fm.fit = f; renderForm(); }
    }).observe(v);
  }
  // 対象の一覧（フォームの画面のサイドバー）
  $("tgQuery").addEventListener("input", () => { fm.q = $("tgQuery").value; renderTargets(); });
  $("tgQuery").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); const b = $("tgList").querySelector("[data-target]"); if (b) chooseTarget(b.dataset.target); }
    if (e.key === "Escape") { e.preventDefault(); fm.q = ""; $("tgQuery").value = ""; renderTargets(); }
  });
  $("tgClear").addEventListener("click", () => { fm.q = ""; $("tgQuery").value = ""; renderTargets(); $("tgQuery").focus(); });
  $("tgOnlyTodo").addEventListener("change", () => { fm.onlyTodo = $("tgOnlyTodo").checked; renderTargets(); savePrefs(); });
  $("tgMenu").addEventListener("click", (e) => { if (e.target.closest("[data-dm]")) { fm.menuOpen = !fm.menuOpen; renderTargets(); } });
  $("tgMenu").addEventListener("change", (e) => {
    const x = e.target.closest("[data-showattr]");
    if (!x) return;
    const L = model.leftAttrs, { chosen } = displayIdx();
    const ids = new Set(chosen.map((i) => L[i].id));
    if (x.checked) ids.add(x.dataset.showattr); else ids.delete(x.dataset.showattr);
    fm.show = L.filter((a) => ids.has(a.id)).map((a) => a.id);
    renderTargets();
    savePrefs();
  });
  $("tgList").addEventListener("click", (e) => { const b = e.target.closest("[data-target]"); if (b) chooseTarget(b.dataset.target); });
  $("tgFoot").addEventListener("click", (e) => { if (e.target.closest("[data-fixtable]")) gotoFirstIdIssue(); });
  // スマホ：サイドバーの外を押したら閉じる
  document.addEventListener("pointerdown", (e) => {
    if (!isPhone() || document.body.classList.contains("side-closed")) return;
    if (e.target.closest?.("aside, .pop, .menu, header.app")) return;
    closeSide();
  });
}
// ヘッダのメニュー（新しく作る・読み込む）：押すと開き、項目を選ぶか、外を押すか、Esc で閉じる。同時に開くのは1つだけ
export const menuBtns = [...document.querySelectorAll(".hmenu > button[aria-haspopup]")];
export const menuOf = (b) => $(b.getAttribute("aria-controls"));
export function closeMenus(except) {
  for (const b of menuBtns) if (b !== except) { menuOf(b).hidden = true; b.setAttribute("aria-expanded", "false"); }
}
