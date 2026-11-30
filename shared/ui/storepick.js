/*
 * 保管庫のフォルダを選ぶ画面（Warp Lab・Weft Lab で共通）。../store/open.js が、覚えたフォルダを許可なしで開けなかったときに出す。
 * ブラウザの決まりで、フォルダの読み書きの許可を求めるには利用者の操作（ボタンを押す）が要るので、画面を出してから求める。
 *   connectStore({ test }) → 起動のときに保管庫を開く（覚えたフォルダを開く → 開けなければ選ぶ画面）。開けなければ null（プレーンな状態で動く）。設定の作りが使えなければ理由を投げる
 *   pickStore({ reason }) → 選ぶ画面を出す（選び直すときも）。「あとで」を選んだら null
 */
import { el, esc } from "./dom.js";
import { savedFolder, useFolder, folderSupported, readConfig, reopenStore, openTestStore } from "../store/open.js";

export async function connectStore({ test = false } = {}) {
  if (test) return openTestStore("test-store-" + (location.pathname.split("/").filter(Boolean)[0] || "app")); // アプリごとに分ける（両方のテストを同時に開いても取り合わない）
  const cfg = await readConfig();
  if (cfg.store !== "folder") throw new Error(`app-config.json の保管庫の作り「${cfg.store}」は、まだ使えません`);
  return (await reopenStore()) || pickStore();
}

let dlg = null;
function build() {
  dlg = el("dialog", "sp");
  dlg.innerHTML = `<h2>保管庫のフォルダを選ぶ</h2>
    <p class="sp-lead">組織の設定・テンプレート・外部の DB・データのライブラリは、保管庫のフォルダ（<code>warpweftlab.json</code> のあるフォルダ）から読みます。
      アップロードも、このフォルダに書きます。</p>
    <ul class="sp-where">
      <li><b>ユーザーテスト</b>：OneDrive で同期した <code>WarpWeftLab</code> のフォルダ</li>
      <li><b>開発</b>：リポジトリの <code>dev-store</code>（<code>start.bat</code> が作る）</li>
    </ul>
    <p class="sp-msg" hidden></p>
    <div class="sp-foot"><button data-later>あとで</button><span class="sp-gap"></span><button data-again hidden></button><button class="primary" data-pick>フォルダを選ぶ…</button></div>`;
  document.body.appendChild(dlg);
}
const msg = (t, warn = true) => { const m = dlg.querySelector(".sp-msg"); m.hidden = !t; m.textContent = t || ""; m.classList.toggle("warn", warn); };

export async function pickStore({ reason = "" } = {}) {
  if (!dlg) build();
  const prev = await savedFolder();
  const again = dlg.querySelector("[data-again]"), pick = dlg.querySelector("[data-pick]");
  again.hidden = !prev;
  if (prev) again.innerHTML = `前回のフォルダ「${esc(prev.name)}」を使う`;
  pick.disabled = !folderSupported();
  msg(!folderSupported() ? "このブラウザでは、保管庫のフォルダを使えません。Microsoft Edge か Google Chrome で開いてください" : reason);
  return new Promise((done) => {
    const finish = (store) => { dlg.removeEventListener("click", onClick); dlg.removeEventListener("cancel", onCancel); dlg.close(); done(store); };
    const tryOpen = async (getHandle) => {
      try {
        const h = await getHandle();
        if (!h) return;
        finish(await useFolder(h));
      } catch (e) {
        if (e?.name === "AbortError") return;   // フォルダを選ばずに閉じた
        msg(e?.message || "フォルダを開けませんでした");
      }
    };
    const onClick = (e) => {
      if (e.target.closest("[data-later]")) finish(null);
      else if (e.target.closest("[data-pick]")) tryOpen(() => window.showDirectoryPicker({ id: "warpweftlab-store", mode: "readwrite" }));
      else if (e.target.closest("[data-again]")) tryOpen(async () => ((await prev.requestPermission({ mode: "readwrite" })) === "granted" ? prev : (msg("フォルダを使う許可がありませんでした"), null)));
    };
    const onCancel = (e) => { e.preventDefault(); finish(null); };
    dlg.addEventListener("click", onClick);
    dlg.addEventListener("cancel", onCancel);
    dlg.showModal();
    (prev ? again : pick).focus();
  });
}
