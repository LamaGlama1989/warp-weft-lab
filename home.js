/* ホーム画面（index.html）：設定のパネルとテーマの切り替え。CSP でページの中のスクリプトを止めるので、ファイルに出した */
// 設定のパネル：歯車で開閉。外を押す・Esc で閉じる
const btn = document.getElementById("btnSet"), pop = document.getElementById("setPop");
const show = (open) => { pop.hidden = !open; btn.setAttribute("aria-expanded", open); };
btn.addEventListener("click", () => show(pop.hidden));
document.addEventListener("click", (e) => { if (!pop.hidden && !e.target.closest(".set")) show(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { show(false); btn.focus(); } });

// テーマ：system（OS に合わせる）・light・dark。system のときは data-theme を外し、覚えたものも消す
const root = document.documentElement;
const radios = [...document.querySelectorAll("input[name=theme]")];
const sync = () => { const t = root.dataset.theme || "system"; for (const r of radios) r.checked = r.value === t; };
sync();
document.addEventListener("labtheme", sync); // ほかのタブで変えたとき
for (const r of radios) {
  r.addEventListener("change", () => {
    if (r.value === "system") delete root.dataset.theme; else root.dataset.theme = r.value;
    try { if (r.value === "system") localStorage.removeItem("lab.theme"); else localStorage.setItem("lab.theme", r.value); } catch (e) {}
  });
}
