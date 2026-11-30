/*
 * ノートブック（JupyterLite）。VISION.md の「JupyterLite」と「解析用の Python モジュール」。
 *   - つないだ縦持ちの表を weft_data.json として、JupyterLite のファイル（ブラウザの保存領域）に書く。weft.py で読む。
 *   - ノートブックは Weft ファイルの一部。JupyterLite の保存領域には、今開いている作業のノートブックだけを置く。
 *     作業を入れ替えたら中を入れ替え、JupyterLite で保存されたら作業（work.notebooks）に写す。実行結果は持たない。
 * 上の半分（toWeftData・stripNotebook など）は画面に依存しない（テストで確かめる）。下の createNotebook が iframe とつなぐ。
 */
import { datasetLabel } from "./join.js";

export const DATA_FORMAT = "weft-lab-data";
export const DATA_VERSION = 1;
export const DATA_FILE = "weft_data.json";
export const LITE_URL = "lite/lab/index.html";
export const PY_URL = "py/weft.py";
// JupyterLite が保存したノートブックを作業の持ち主と結び付ける印（今どの作業のノートブックが入っているか）
export const OWNER_KEY = "weft:nbOwner";

// 書き出した日時は、この PC の時刻（時差付き）で書く。weft.load() の要約にそのまま出す
export function localIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0"), off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${off >= 0 ? "+" : "-"}${p(Math.floor(Math.abs(off) / 60))}:${p(Math.abs(off) % 60)}`;
}

/* weft_data.json の中身：つないだ縦持ちの表（アップロード形式と同じ columns・rows）とデータセットの一覧
 * 外部の DB の ID の列と、そこから付けた列は of（付いている先の列の名前。join.js の follow）を持つ（weft.py の wide() が使う） */
export function toWeftData(work, j) {
  const count = new Map();
  for (const i of j.rowDs) count.set(i, (count.get(i) || 0) + 1);
  const datasets = work.datasets.map((d, i) => [d, i]).filter(([d]) => d.on !== false).map(([d, i]) => ({
    label: datasetLabel(d), title: d.title || "", fileName: d.fileName || "", id: d.id, rows: count.get(i) || 0, columns: j.colsOf[i] || [],
  }));
  return {
    format: DATA_FORMAT, version: DATA_VERSION, exportedAt: localIso(), title: work.title || "",
    columns: j.header.map((name) => ({ name, ...(j.follow?.[name] ? { of: j.follow[name] } : {}) })), rows: j.rows, datasets,
  };
}

/* Weft ファイルに入れるノートブック：コードだけ（実行結果・実行の番号は外す） */
export function stripNotebook(nb) {
  const out = JSON.parse(JSON.stringify(nb || {}));
  out.cells = (out.cells || []).map((c) => {
    if (c.cell_type === "code") { c.outputs = []; c.execution_count = null; }
    return c;
  });
  return out;
}
const cell = (type, src) => ({ cell_type: type, metadata: {}, source: src, ...(type === "code" ? { outputs: [], execution_count: null } : {}) });

/* 最初のノートブック（ノートブックがまだない作業で、初めて開いたとき） */
export function starterNotebook() {
  return {
    nbformat: 4, nbformat_minor: 5,
    metadata: { kernelspec: { name: "python", display_name: "Python (Pyodide)", language: "python" }, language_info: { name: "python" } },
    cells: [
      cell("markdown", "# 解析\n\nWeft Lab でつないだデータを `weft.load()` で読み込みます。つなぎ方を変えると、`weft_data.json` が書き直されるので、もう一度読み込んでください。\n\n" +
        "- `weft.load()`：つないだ縦持ちの表（値は元の文字のまま。NA は None、未入力の行は外す）\n- `weft.datasets()`：データセットの一覧\n- `weft.wide(df)`：項目ごとの列に広げた表（型に従って数値などに直す）\n\n" +
        "pandas・numpy・scipy・matplotlib が使えます。ほかのパッケージは `%pip install パッケージ名` で入れてください（開き直すと消えます）。"),
      cell("code", "import weft\ndf = weft.load()\ndf.head()"),
      cell("code", "w = weft.wide(df)\nw.head()"),
    ],
  };
}

const isNb = (m) => m.type === "notebook" || m.name.endsWith(".ipynb");

/*
 * iframe の JupyterLite とつなぐ。host が渡すもの：
 *   frame（iframe）・getData（weft_data.json の中身。つないだ表がなければ null）・getNotebooks・setNotebooks（作業に写す。own は自分で入れた直後）・
 *   ownerKey（今の作業の印）・onState（読み込み中・使える・失敗の知らせ）・onData（weft_data.json を書いた）
 * 戻すもの：open（初めて画面を出したときに読み込む）・writeData（つなぎ方が変わった）・replace（作業を入れ替えた）・
 *   flush（保存の前に、JupyterLite で保存していない編集を保存して作業に写す）
 */
export function createNotebook(host) {
  let app = null, loading = null, pullTimer = null, quiet = 0, dataTimer = null;
  const contents = () => app.serviceManager.contents;

  async function waitApp() {
    const w = host.frame.contentWindow;
    for (let i = 0; i < 600; i++) {
      const a = w?.jupyterapp;
      if (a?.serviceManager?.contents) {
        await a.started;
        await a.restored;
        await a.serviceManager.ready;
        return a;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("JupyterLite が起動しませんでした");
  }
  function open() {
    if (loading) return loading;
    host.onState("loading");
    loading = new Promise((resolve) => {
      host.frame.addEventListener("load", resolve, { once: true });
      host.frame.src = LITE_URL;
    }).then(waitApp).then(async (a) => {
      app = a;
      // JupyterLite で保存された（作った・名前を変えた・消した も）ノートブックを、作業に写す
      contents().fileChanged.connect((_, ch) => {
        const p = ch.newValue?.path || ch.oldValue?.path || "";
        if (p.endsWith(".ipynb") && !quiet) schedulePull();
      });
      await sync();
      host.onState("ready");
    }).catch((e) => { console.error(e); loading = null; host.onState("error", e); });
    return loading;
  }

  // 一番上のフォルダのノートブック（weft.py を import できる場所。サブフォルダは使わない）
  async function list() {
    const dir = await contents().get("", { content: true });
    return (dir.content || []).filter(isNb).sort((a, b) => a.name.localeCompare(b.name, "ja"));
  }
  // own：自分で入れた直後（作業が変わったことにしない）
  async function pull(own = false) {
    if (!app) return;
    const nbs = [];
    for (const m of await list()) {
      const f = await contents().get(m.path, { content: true, type: "notebook" });
      nbs.push({ path: m.path, content: stripNotebook(f.content) });
    }
    host.setNotebooks(nbs, own);
  }
  function schedulePull() { clearTimeout(pullTimer); pullTimer = setTimeout(() => pull().catch(console.error), 300); }

  // 作業が入れ替わっていたら（印が違えば）、JupyterLite のノートブックを作業のものに入れ替える。同じなら JupyterLite の方が新しい
  async function sync() {
    await writePy();
    await writeDataNow();
    let owner = null;
    try { owner = localStorage.getItem(OWNER_KEY); } catch {}
    // 印が同じでも、JupyterLite が空で作業にノートブックがあれば（ブラウザの保存領域が消えたなど）、作業の方から戻す
    if (owner === host.ownerKey() && ((await list()).length || !host.getNotebooks().length)) { await pull(); return; }
    await replaceNow(host.getNotebooks());
  }
  async function replaceNow(nbs) {
    quiet++;
    try {
      await app.commands.execute("application:close-all").catch(() => {});
      for (const m of await list()) await contents().delete(m.path);
      const put = nbs.length ? nbs : [{ path: "解析.ipynb", content: starterNotebook() }];
      for (const n of put) await contents().save(n.path, { type: "notebook", format: "json", content: n.content });
      try { localStorage.setItem(OWNER_KEY, host.ownerKey()); } catch {}
      // 最初のノートブックを開いておく（何もない画面から探さなくてよいように）
      app.commands.execute("docmanager:open", { path: put[0].path }).catch(() => {});
    } finally { quiet--; }
    // 自分で入れたもの（最初のノートブックなど）を作業に写す
    await pull(true);
  }
  // weft.py は、開くたびにアプリと同じ版で書き直す。JupyterLite の中で編集して保存した写しがブラウザに残ると、
  // アプリを新しくしても古い weft.py が使われ続けるため（中で書き換えた内容は消える）。読めなければ、組み立てのときに入れたものを使う
  async function writePy() {
    try {
      const r = await fetch(PY_URL, { cache: "no-cache" });
      if (!r.ok) throw new Error(`${PY_URL}：${r.status}`);
      await contents().save("weft.py", { type: "file", format: "text", mimetype: "text/x-python", content: await r.text() });
    } catch (e) { console.error(e); }
  }
  async function writeDataNow() {
    if (!app) return;
    const d = host.getData();
    if (!d) { await contents().delete(DATA_FILE).catch(() => {}); host.onData(null); return; }
    await contents().save(DATA_FILE, { type: "file", format: "text", mimetype: "application/json", content: JSON.stringify(d) });
    host.onData(d);
  }
  return {
    open,
    get ready() { return !!app; },
    writeData() { if (!app) return; clearTimeout(dataTimer); dataTimer = setTimeout(() => writeDataNow().catch(console.error), 500); },
    // 作業を入れ替えた：開いていれば今すぐ入れ替える。まだなら、開いたときに印の違いで入れ替わる
    async replace() { if (app) { await writeDataNow(); await replaceNow(host.getNotebooks()); } },
    // 保存の前：JupyterLite で保存していない編集を保存してから、作業に写す
    async flush() {
      if (!app) return;
      clearTimeout(pullTimer);
      await app.commands.execute("docmanager:save-all").catch(console.error);
      await pull();
    },
  };
}
