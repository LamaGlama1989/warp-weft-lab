/*
 * テーマ（Warp Lab・Weft Lab・ホーム画面で共通）。ホーム画面の設定で選んだテーマ（localStorage の lab.theme：light / dark）を、
 * 描く前に <html data-theme> に当てる。値がなければ data-theme を付けず、OS の設定（prefers-color-scheme）に任せる。
 * CSS のダークは「OS がダークで light を選んでいない」か「dark を選んだ」ときに効く（:root:not([data-theme=light]) と :root[data-theme=dark]）。
 * ほかのタブでテーマを変えたら、開いている画面も追いかける（storage）。変わったら document に "labtheme" を送る（グラフの描き直しなど）。
 * <head> の中で、CSS より前に普通の <script>（module でなく）として読み込むこと。
 */
(function () {
  function apply() {
    var t = null;
    try { t = localStorage.getItem("lab.theme"); } catch (e) {}
    var root = document.documentElement, prev = root.getAttribute("data-theme") || "";
    if (t === "light" || t === "dark") root.setAttribute("data-theme", t); else root.removeAttribute("data-theme");
    if ((root.getAttribute("data-theme") || "") !== prev) document.dispatchEvent(new Event("labtheme"));
  }
  apply();
  addEventListener("storage", function (e) { if (e.key === "lab.theme" || e.key === null) apply(); });
})();
