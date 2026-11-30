/*
 * Warp Lab の画面：横持ちの表の取り込みのダイアログ（計算は warp/model/wide.js）。
 */
import { $, LONG_TOAST_MS, esc, toast } from "../../shared/ui/dom.js";
import { HUES, cname } from "../model/table.js";
import { newTable } from "../model/formats.js";
import { buildImport, colName, detectSep, fillHead, guessRoles, importGrid, isNumLike, unwrapUnit } from "../model/wide.js";
import { pushHistory, setState, undo } from "./core.js";
import { openInput } from "./form.js";
import { reset } from "./render.js";

/* ---------- 横持ちの表の取り込み（計算は warp/model/wide.js） ---------- */
export const IMP_PREVIEW_ROWS = 30;              // 見本に出す値の行の数
// 取り込みのダイアログ。grid: 貼り付けた表、o: 設定（guessImport の形）、res: 直近の buildImport の結果
export const imp = { grid: null, o: null, res: null };
export function openImport() {
  Object.assign(imp, { grid: null, o: null, res: null });
  $("impText").value = "";
  renderImport();
  $("impDlg").showModal();
  $("impText").focus();
}
// 貼り付けた文字を読む。区切り（タブか CSV のカンマ）は自動で見分け、どちらで読んだかを貼り付け欄の下に出す
export function readImportText(text) {
  const sep = detectSep(text), grid = importGrid(text, sep);
  imp.grid = grid.length ? grid : null;
  imp.o = imp.grid ? { ...guessImport(grid), title: "" } : null;
  $("impFmt").textContent = imp.grid ? (sep === "," ? "CSV（カンマ区切り）として読みました" : "表計算ソフトの表（タブ区切り）として読みました") : "";
  renderImport();
}
// keepRoles: 条件の名前の入力中は、役割の欄を作り直さない（入力中の欄を保つ）
export function renderImport({ keepRoles = false } = {}) {
  const g = imp.grid, o = imp.o, e = esc;
  $("impSet").hidden = $("impPrev").hidden = !g;
  if (!g) { $("impGo").disabled = true; $("impSum").textContent = ""; $("impMsgs").innerHTML = ""; return; }
  const nc = g[0].length, res = imp.res = buildImport(g, o), { head, filled } = fillHead(g, o);
  const isAttr = (c) => c < o.L || c >= nc - o.R;
  const step = (k, label, v, min, max) => `<div class="imp-step"><span class="lab">${label}</span>` +
    `<button class="small" data-step="${k}" data-d="-1"${v <= min ? " disabled" : ""} aria-label="${label}を減らす">−</button><b>${v}</b>` +
    `<button class="small" data-step="${k}" data-d="1"${v >= max ? " disabled" : ""} aria-label="${label}を増やす">＋</button></div>`;
  $("impSteps").innerHTML = step("H", "見出しの行", o.H, 1, g.length - 1) + step("L", "左の行属性の列", o.L, 0, nc - 1 - o.R) + step("R", "右の行属性の列", o.R, 0, nc - 1 - o.L);
  if (!keepRoles) $("impRoles").innerHTML = o.roles.map((role, r) => {
    const ex = [...new Set(head[r].filter((v, c) => v && !isAttr(c)))];
    const seg = [["item", "項目"], ["unit", "単位"], ["cond", "条件"], ["skip", "使わない"]].map(([k, nm]) => `<button data-role="${k}" data-r="${r}" class="${role === k ? "on" : ""}">${nm}</button>`).join("");
    return `<div class="imp-role"><span class="no">${r + 1} 行目</span><div class="seg">${seg}</div>` +
      (role === "cond" ? `<input data-cname="${r}" value="${e(o.names[r])}" placeholder="条件の名前（例: 温度）" spellcheck="false" autocomplete="off">` : `<span class="sp"></span>`) +
      `<span class="ex" title="${e(ex.join("・"))}">${ex.length ? e(ex.slice(0, 6).join("・") + (ex.length > 6 ? "…" : "")) : "（値の列は空）"}</span></div>`;
  }).join("");
  // 見本：見出しの行は役割の色、行属性の列は緑。結合を埋めたセルは斜体
  const condHue = (r) => HUES[o.roles.slice(0, r).filter((x) => x === "cond").length % HUES.length];
  const top = `<tr><th></th>${g[0].map((_, c) => `<th class="${isAttr(c) ? "a" : ""}">${colName(c)}${isAttr(c) ? " 行属性" : ""}</th>`).join("")}</tr>`;
  const body = g.slice(0, o.H + IMP_PREVIEW_ROWS).map((row, r) => `<tr><th class="rn">${r + 1}</th>` + row.map((v, c) => {
    if (r >= o.H) return `<td class="${isAttr(c) ? "da" : isNumLike(v) ? "num" : ""}">${e(v)}</td>`;
    if (isAttr(c)) return `<td class="ih ia">${e(v)}</td>`;
    const role = o.roles[r], f = filled.has(r + "," + c) ? " if" : "", t = e(head[r][c]);
    return role === "item" ? `<td class="ih ii${f}">${t}</td>` : role === "unit" ? `<td class="ih iu${f}">${e(unwrapUnit(head[r][c]))}</td>` : role === "cond" ? `<td class="ih ic cc${f}" style="--h:${condHue(r)}">${t}</td>` : `<td class="ih is">${e(v)}</td>`;
  }).join("") + `</tr>`).join("");
  const more = g.length > o.H + IMP_PREVIEW_ROWS ? `<div class="imp-more">ほか ${g.length - o.H - IMP_PREVIEW_ROWS} 行</div>` : "";
  $("impPrev").innerHTML = `<table><thead>${top}</thead><tbody>${body}</tbody></table>${more}`;
  $("impMsgs").innerHTML = [...res.errors.map((t) => `<li class="e">${e(t)}</li>`), ...res.warns.map((t) => `<li class="w">${e(t)}</li>`)].join("");
  const s = res.stats;
  $("impSum").textContent = s ? `行属性 ${s.attrs}・項目 ${s.items}・条件 ${s.conds}・値の列 ${s.cols}・${s.rows} 行 → 縦持ち ${s.values} レコード` : "";
  $("impGo").disabled = !res.state;
}
export function setupImport() {
  {
    const d = $("impDlg");
    $("btnImport").addEventListener("click", openImport);
    $("impText").addEventListener("input", () => readImportText($("impText").value));
    d.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b || b.disabled) return;
      const o = imp.o, k = b.dataset;
      if (k.impclose != null) { d.close(); return; }
      if (k.step) {
        o[k.step] += +k.d;
        if (k.step === "H") Object.assign(o, guessRoles(imp.grid, o.H, o.L, o.R)); // 見出しの行数が変わったら、役割を推測し直す
        renderImport();
      } else if (k.role) {
        const r = +k.r;
        if (k.role === "item") o.roles = o.roles.map((x) => x === "item" ? "cond" : x); // 項目の行は1つだけ
        if (k.role === "unit") o.roles = o.roles.map((x) => x === "unit" ? "skip" : x); // 単位の行も1つだけ
        o.roles[r] = k.role;
        renderImport();
      }
    });
    d.addEventListener("input", (ev) => {
      const r = ev.target.dataset.cname;
      if (r == null) return;
      imp.o.names[+r] = ev.target.value;
      renderImport({ keepRoles: true });
    });
    $("impGo").addEventListener("click", () => {
      const res = imp.res;
      if (!res?.state) return;
      pushHistory();
      setState(newTable(res.state));
      openInput("grid");
      reset();
      d.close();
      const s = res.stats;
      toast(`取り込みました（${s.rows} 行・値の列 ${s.cols}）。元に戻すと前の表に戻ります`, LONG_TOAST_MS, { label: "元に戻す（Ctrl+Z）", run: undo });
    });
  }
}
