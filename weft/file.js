/*
 * Weft ファイル（.weft、中身は JSON）。VISION.md の「Weft ファイル」。画面に依存しない。
 *   データセット（サーバーができるまでは元のデータのコピーを入れる）・そろえ方・集計・グラフ・ノートブック。
 *   つないだ結果そのものは入れない（同じ手順でいつでも作り直せる）。
 * 集計・グラフは画面の設定、ノートブックは [{ path, content }]（content は .ipynb の中身。実行結果は入れない。notebook.js）。
 * 外部の DB との連携の設定（link）も入れる（dblink.js）。DB の中身は入れない（開くたびに DB から読む）。
 */
import { readUpload, UPLOAD_FORMAT, UPLOAD_VERSION } from "../shared/long.js";
import { emptyAlign, setAlign, SEP } from "./join.js";
import { emptyLink, readLink } from "./dblink.js";

export const WEFT_FORMAT = "weft-lab-file";
export const WEFT_VERSION = 1;
export const WEFT_EXT = ".weft";

export const emptyWork = () => ({ title: "", datasets: [], align: emptyAlign(), link: emptyLink(), stats: null, graph: null, notebooks: [] });

export function toWeftFile(w) {
  return {
    format: WEFT_FORMAT, version: WEFT_VERSION, savedAt: new Date().toISOString(), title: w.title,
    // データセットは、アップロード形式と同じ持ち方で入れる（読むときも readUpload で確かめる）
    datasets: w.datasets.map((d) => ({ format: UPLOAD_FORMAT, version: UPLOAD_VERSION, id: d.id, title: d.title, ...(d.meta ? { meta: d.meta } : {}), fileName: d.fileName,
                                       savedAt: d.savedAt, on: d.on !== false, columns: d.columns, rows: d.rows })),
    align: w.align, link: w.link, stats: w.stats, graph: w.graph, notebooks: w.notebooks,
  };
}

/* Weft ファイルを読む。recipeOnly なら「つなぎ方だけ使う」（データセットとそろえ方だけ。集計・グラフ・ノートブックは空） */
export function fromWeftFile(obj, { recipeOnly = false } = {}) {
  if (obj?.format !== WEFT_FORMAT) throw new Error("Weft ファイル（Weft Lab で保存した .weft）ではありません");
  if (obj.version !== WEFT_VERSION) throw new Error("この版のアプリでは読めない Weft ファイルです");
  const w = emptyWork();
  w.title = String(obj.title ?? "");
  w.datasets = (obj.datasets || []).map((x, i) => {
    try { return { ...readUpload(x, x.fileName), on: x.on !== false }; }
    catch (e) { throw new Error(`${i + 1} 番目のデータセット：${e.message}`); }
  });
  // そろえ方は1つずつ確かめて入れる（決まった列の名前へのそろえなど、使えないものは捨てる）
  const a = obj.align || {};
  for (const kind of ["cols", "items", "values", "types"]) {
    for (const [k, v] of Object.entries(a[kind] || {})) {
      if (kind !== "cols" && !k.includes(SEP)) continue;
      try { setAlign(w.align, kind, k, v); } catch {}
    }
  }
  w.link = readLink(obj.link);
  if (!recipeOnly) { w.stats = obj.stats ?? null; w.graph = obj.graph ?? null; w.notebooks = Array.isArray(obj.notebooks) ? obj.notebooks : []; }
  return w;
}
