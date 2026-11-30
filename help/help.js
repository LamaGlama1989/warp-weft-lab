/* 操作マニュアル（help/index.html）：スライドの切り替え・目次・拡大縮小。CSP でページの中のスクリプトを止めるので、ファイルに出した */
const slides = [...document.querySelectorAll(".slide")];
const deck = document.getElementById("deck"), stage = document.getElementById("stage");
const count = document.getElementById("count"), ttl = document.getElementById("ttl"), progress = document.getElementById("progress");
const btnPrev = document.getElementById("btnPrev"), btnNext = document.getElementById("btnNext");
const toc = document.getElementById("toc"), btnToc = document.getElementById("btnToc"), tocList = document.getElementById("tocList");
let cur = 0;

// 各スライドの右下に番号、左下にアプリ名（表紙と区切りには出さない）
slides.forEach((s, i) => {
  if (s.classList.contains("cover") || s.classList.contains("sect")) return;
  s.insertAdjacentHTML("beforeend", `<span class="pg">${i + 1} / ${slides.length}</span><span class="brand"><svg width="14" height="14"><use href="#i-mark"/></svg>Warp Lab / Weft Lab 操作マニュアル</span>`);
});

// 目次：data-sec の区切りごとに見出しを入れる
let sec = "";
slides.forEach((s, i) => {
  if (s.dataset.sec !== sec) { sec = s.dataset.sec; tocList.insertAdjacentHTML("beforeend", `<li class="sec">${sec}</li>`); }
  tocList.insertAdjacentHTML("beforeend", `<li><a href="#${i + 1}" data-i="${i}"><span class="n">${i + 1}</span>${s.dataset.title}</a></li>`);
});
const tocLinks = [...tocList.querySelectorAll("a")];
tocList.addEventListener("click", (e) => { const a = e.target.closest("a"); if (!a) return; e.preventDefault(); go(+a.dataset.i); showToc(false); });
const showToc = (open) => { toc.hidden = !open; btnToc.setAttribute("aria-expanded", open); if (open) { tocLinks[cur].focus({ preventScroll: true }); tocLinks[cur].scrollIntoView({ block: "nearest" }); } };
btnToc.addEventListener("click", () => showToc(toc.hidden));
document.addEventListener("click", (e) => { if (!toc.hidden && !e.target.closest("#toc, #btnToc")) showToc(false); });

function go(i) {
  cur = Math.max(0, Math.min(slides.length - 1, i));
  slides.forEach((s, j) => s.classList.toggle("on", j === cur));
  count.textContent = `${cur + 1} / ${slides.length}`;
  ttl.textContent = slides[cur].dataset.title;
  progress.style.width = `${(cur + 1) / slides.length * 100}%`;
  btnPrev.disabled = cur === 0; btnNext.disabled = cur === slides.length - 1;
  tocLinks.forEach((a, j) => a.setAttribute("aria-current", j === cur));
  history.replaceState(null, "", `#${cur + 1}`);
}
btnPrev.addEventListener("click", () => go(cur - 1));
btnNext.addEventListener("click", () => go(cur + 1));

// 1280×720 を、下の操作の段を除いた画面に収まる大きさにする
function fit() {
  const r = stage.getBoundingClientRect(), pad = innerWidth < 640 ? 8 : 20;
  deck.style.transform = `scale(${Math.min((r.width - pad * 2) / 1280, (r.height - pad * 2) / 720)})`;
}
addEventListener("resize", fit);

const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
document.getElementById("btnFull").addEventListener("click", full);

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Escape" && !toc.hidden) { showToc(false); btnToc.focus(); return; }
  if (!toc.hidden && (e.key === "ArrowUp" || e.key === "ArrowDown")) {   // 目次の中は上下で動く
    e.preventDefault(); const k = tocLinks.indexOf(document.activeElement);
    tocLinks[Math.max(0, Math.min(tocLinks.length - 1, (k < 0 ? cur : k) + (e.key === "ArrowDown" ? 1 : -1)))].focus(); return;
  }
  const k = e.key;
  if (k === "ArrowRight" || k === "PageDown" || (k === " " && !e.shiftKey)) { e.preventDefault(); go(cur + 1); }
  else if (k === "ArrowLeft" || k === "PageUp" || (k === " " && e.shiftKey)) { e.preventDefault(); go(cur - 1); }
  else if (k === "Home") { e.preventDefault(); go(0); }
  else if (k === "End") { e.preventDefault(); go(slides.length - 1); }
  else if (k === "t" || k === "T") showToc(toc.hidden);
  else if (k === "f" || k === "F") full();
});
// スワイプ（スマホ・タブレット）
let sx = null;
stage.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
stage.addEventListener("touchend", (e) => { if (sx === null) return; const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 50) go(cur + (dx < 0 ? 1 : -1)); sx = null; });

addEventListener("hashchange", () => { const n = parseInt(location.hash.slice(1), 10); if (n && n - 1 !== cur) go(n - 1); });
go((parseInt(location.hash.slice(1), 10) || 1) - 1);
fit();
