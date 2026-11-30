/*
 * Weft Lab の画面：ノートブックの画面（JupyterLite。つなぎ方は ../notebook.js）。
 */
import { DATA_FILE, PY_URL, createNotebook, toWeftData } from "../notebook.js";
import { $, LONG_TOAST_MS, download, toast } from "../../shared/ui/dom.js";
import { fmt, nbKey, setDirty, view, work } from "./core.js";
import { scheduleSave } from "./persist.js";

/* ---------- ノートブック（JupyterLite） ----------
 * 初めてノートブックの画面を出したときに読み込む。つないだ表は weft_data.json として渡し、つなぎ方を変えるたびに書き直す。
 * ノートブックは Weft ファイルの一部（work.notebooks。コードだけ）。JupyterLite で保存されたら作業に写す */
export const nbData = () => (view.j.rows.length ? toWeftData(work, view.j) : null);
export const hhmm = (d) => d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
export function nbMsg(text, retry) {
  const m = $("nbMsg");
  m.hidden = !text;
  m.textContent = text || "";
  if (retry) {
    const b = document.createElement("button");
    b.className = "small"; b.textContent = "もう一度読み込む";
    b.addEventListener("click", () => NB.open());
    m.appendChild(b);
  }
}
export const NB = createNotebook({
  frame: $("nbFrame"), getData: nbData, getNotebooks: () => work.notebooks, ownerKey: () => nbKey,
  setNotebooks(nbs, own) {
    if (JSON.stringify(nbs) === JSON.stringify(work.notebooks)) return;
    work.notebooks = nbs;
    if (!own) setDirty(true);
    scheduleSave();
  },
  onData(d) {
    $("nbFresh").hidden = !d;
    $("nbFresh").textContent = d ? `つないだデータを渡しました（${hhmm(new Date(d.exportedAt))}・最新）` : "";
    $("nbStatus").textContent = d ? `${DATA_FILE}・${fmt(d.rows.length)} 行` : "つないだデータがありません（データの画面で、データセットを加えてください）";
  },
  onState(st) {
    if (st === "loading") nbMsg("ノートブック（JupyterLite）を読み込んでいます…");
    else if (st === "ready") nbMsg("");
    else nbMsg("ノートブックを読み込めませんでした。インターネットにつながっているか確かめてください", true);
  },
});
export function setupNotebook() {
  $("nbExport").addEventListener("click", async () => {
    const d = nbData();
    if (!d) { toast("つないだデータがありません。データの画面で、データセットを加えてください"); return; }
    try {
      const py = await (await fetch(PY_URL, { cache: "no-cache" })).text();
      download(DATA_FILE, JSON.stringify(d), "application/json");
      setTimeout(() => download("weft.py", py, "text/x-python;charset=utf-8"), 300); // 2つ続けて落とすと、ブラウザが1つ目を落とさないことがある
      toast(`${DATA_FILE} と weft.py を書き出しました。同じフォルダに置いて、import weft → weft.load("${DATA_FILE}") で読めます`, LONG_TOAST_MS);
    } catch { toast("weft.py を読めませんでした"); }
  });
}
