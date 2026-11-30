/*
 * Weft Lab の「DB と連携」。つないだ表に、外部の DB の情報を横に付ける。画面に依存しない（テストからそのまま呼ぶ）。
 * VISION.md「外部の DB との連携 → 使うアプリでの横付け」。連携する DB は組織の設定（../shared/site.js）から読む。
 *
 * 連携の設定（work.link。Weft ファイルに入れる）：{ DB の id → { on, cols, parts } }
 *   on   ：横に付けるか
 *   cols ：付ける DB の列（省略すると、鍵の列のほかすべて）
 *   parts：行属性から鍵を作る DB で、鍵の部品に使うつないだ表の列の名前（parts の順。省略すると、部品と同じ名前の列）
 * 鍵の取り方
 *   ID の列を持つ DB（key.kind が column）：つないだ表の ID の列（Warp Lab で連携したデータだけが持つ）の値
 *   行属性から作る DB（key.kind が compose）：選んだ列の値をつないで作る（composeKey）。作った鍵の列も付ける
 * 付けた列は分類の列の後ろ（項目の前）に足す。名前は「DB の名前_DB の列」（例：LCCDB_名前）。
 * 鍵がない・DB に見つからない行は null（NA）。ID の列を持つ DB から付けた列は、ID の列と同じ列に付いているものとする（follow。join.js）。
 */
import { composeKey } from "../shared/site.js";

export const emptyLink = () => ({});

// 連携の設定を確かめて入れる（Weft ファイルを読むとき）
export function readLink(obj) {
  const out = {};
  for (const [id, x] of Object.entries(obj && typeof obj === "object" ? obj : {})) {
    if (!x || typeof x !== "object") continue;
    out[id] = { on: x.on === true,
                ...(Array.isArray(x.cols) ? { cols: x.cols.map(String) } : {}),
                ...(Array.isArray(x.parts) ? { parts: x.parts.map((p) => (p == null ? "" : String(p))) } : {}) };
  }
  return out;
}

// DB の列のうち、付けられるもの（鍵の列のほか）と、付けると決めたもの
const keyName = (db) => (db.key.kind === "column" ? db.key.column : db.key.name);
export const dbCols = (db, data) => (data?.columns || []).filter((c) => c !== keyName(db));
export const chosenCols = (db, data, set) => (Array.isArray(set?.cols) ? dbCols(db, data).filter((c) => set.cols.includes(c)) : dbCols(db, data));
// 鍵の部品に使う列（設定がなければ、部品と同じ名前の列があればそれ）
export const partCols = (db, header, set) => db.key.parts.map((p, i) => {
  const c = set?.parts?.[i];
  return c != null && c !== "" ? c : header.includes(p.label) ? p.label : "";
});

/* 付ける。j は joinData の結果、data は DB の id → 読んだ DB（readDb の形。読めていなければなし）
 * 戻り値：{ j: 列を足したつないだ表（header・rows・classCols を差し替える）, report: { DB の id → 様子 } }
 *   様子：{ ok（付けられる）, why（付けられない理由）, added（足した列の名前）, keyed（鍵のある行）, found（DB に見つかった行）,
 *           missing（DB に見つからない鍵 → 行の数）, unbuilt（鍵を作れない理由 → 行の数） } */
export function attachDb(j, site, link, data) {
  const report = {}, add = [], follow = {}; // add：[{ name, values }]
  const at = j.header.length - 4; // 足す位置（項目の前）
  const taken = new Set(j.header);
  const uniq = (name) => { let s = name, k = 2; while (taken.has(s)) s = `${name}_${k++}`; taken.add(s); return s; };
  for (const db of site.dbs) {
    const set = link[db.id], d = data[db.id], r = { ok: false, why: "", added: [], keyed: 0, found: 0, missing: new Map(), unbuilt: new Map() };
    report[db.id] = r;
    // 鍵を取る（行ごと）
    let keys;
    if (db.key.kind === "column") {
      const ki = j.header.indexOf(db.key.column);
      if (ki < 0) { r.why = `つないだデータに ${db.key.column} の列がありません（Warp Lab で「${db.label}」の DB と連携したデータだけが持ちます）`; continue; }
      keys = j.rows.map((row) => (row[ki] == null || row[ki] === "" ? null : String(row[ki])));
    } else {
      const cols = partCols(db, j.header, set), idx = cols.map((c) => (c ? j.header.indexOf(c) : -1));
      const lack = db.key.parts.filter((p, i) => idx[i] < 0).map((p) => p.label);
      if (lack.length) { r.why = `鍵の部品（${lack.join("・")}）に当たる列を選んでください`; continue; }
      keys = j.rows.map((row) => {
        const c = composeKey(db, idx.map((i) => row[i]));
        if (!c.key) r.unbuilt.set(c.why, (r.unbuilt.get(c.why) || 0) + 1);
        return c.key;
      });
    }
    r.ok = true;
    if (!d) { r.why = "DB を読めていません"; r.ok = false; continue; }
    r.keyed = keys.filter(Boolean).length;
    const recs = keys.map((k) => {
      if (!k) return null;
      const rec = d.byKey.get(k);
      if (rec) r.found++; else r.missing.set(k, (r.missing.get(k) || 0) + 1);
      return rec || null;
    });
    if (!set?.on) continue;
    if (db.key.kind === "compose") { const name = uniq(db.key.name); r.added.push(name); add.push({ name, values: keys }); }
    for (const c of chosenCols(db, d, set)) {
      const name = uniq(`${db.id}_${c}`);
      r.added.push(name);
      if (db.key.kind === "column" && j.follow[db.key.column]) follow[name] = j.follow[db.key.column];
      add.push({ name, values: recs.map((rec) => (rec ? (rec.row[c] == null ? "" : String(rec.row[c])) : null)) });
    }
  }
  if (!add.length) return { j, report };
  const header = [...j.header.slice(0, at), ...add.map((a) => a.name), ...j.header.slice(at)];
  const rows = j.rows.map((row, k) => [...row.slice(0, at), ...add.map((a) => a.values[k]), ...row.slice(at)]);
  return { j: { ...j, header, rows, classCols: [...j.classCols, ...add.map((a) => a.name)], follow: { ...j.follow, ...follow } }, report };
}
