/*
 * 画面の小さな道具（Warp Lab・Weft Lab・共通の部品で共通）。
 *   $(id)・el(tag, cls, text)  ：要素を取る・作る
 *   esc(s)                     ：HTML に埋め込む文字のエスケープ（属性の " ' も）。画面に出す文字はすべてこれを通す
 *   toast(msg, ms, action)     ：画面の下の通知（#toast）。msg の改行はそのまま改行で出す。action: { label, run } でボタンを付ける
 *   download(name, content, type)：ファイルとして保存させる
 *   safeName(s, fallback)      ：ファイル名に使えない文字を _ にする（空なら fallback）
 */
export const TOAST_MS = 2400;       // 通知を出しておく時間（ふつう）
export const LONG_TOAST_MS = 6000;  // 長い通知・元に戻すボタン付きの通知

export const $ = (id) => document.getElementById(id);

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

let toastTimer = null;
export function toast(msg, ms = TOAST_MS, action) {
  const t = $("toast");
  if (!t) return;
  t.replaceChildren(el("span", "", msg));
  if (action) {
    const b = el("button", "", action.label);
    b.type = "button";
    b.addEventListener("mousedown", (e) => e.preventDefault()); // 入力欄のフォーカスを奪わない
    b.addEventListener("click", () => { t.classList.remove("show"); action.run(); });
    t.appendChild(b);
  }
  t.classList.toggle("has-act", !!action);
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

export function download(name, content, type) {
  const a = el("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const safeName = (s, fallback) => (String(s ?? "").trim() || fallback).replace(/[\\/:*?"<>|]/g, "_");
