/*
 * 自動保存の置き場所（ブラウザの IndexedDB）。今開いている作業1つ分を、キー1つに入れる。
 * localStorage は 5MB ほどで「自動保存できません」になる（データセットのコピーとノートブックが入るため）ので、IndexedDB に置く。
 * 値は JSON にせず、そのまま入れる（IndexedDB が写しを作る）。画面に依存しない。
 * IndexedDB が使えないブラウザ（プライベートの窓の一部など）では、localStorage に JSON で置く（前と同じ）。
 */
const DB_NAME = "weft-lab", DB_VERSION = 1, STORE = "work";

function openDb(name) {
  return new Promise((resolve, reject) => {
    let req;
    try { req = indexedDB.open(name, DB_VERSION); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB を開けませんでした（ほかのタブが古い版で開いています）"));
  });
}
const done = (tx, req) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve(req?.result);
  tx.onabort = tx.onerror = () => reject(tx.error || req?.error || new Error("IndexedDB に書けませんでした"));
});

/* get・set・del はどれも Promise。kind は "indexeddb" か "localstorage"（どちらに置いているか） */
export async function createStore(name = DB_NAME) {
  try {
    const db = await openDb(name);
    // 書き込みはすぐに確定させる（タブを閉じる直前の書き込みが、確定を待つあいだに捨てられないように）
    const run = (mode, fn) => {
      const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE)), p = done(tx, req);
      if (mode === "readwrite") tx.commit?.();
      return p;
    };
    return {
      kind: "indexeddb",
      get: (key) => run("readonly", (s) => s.get(key)),
      set: (key, value) => run("readwrite", (s) => s.put(value, key)),
      del: (key) => run("readwrite", (s) => s.delete(key)),
      close: () => db.close(),
    };
  } catch (e) {
    console.warn("IndexedDB が使えないので、自動保存は localStorage に置きます", e);
    const k = (key) => `${name}:${key}`;
    return {
      kind: "localstorage",
      get: async (key) => { const raw = localStorage.getItem(k(key)); return raw == null ? undefined : JSON.parse(raw); },
      set: async (key, value) => { localStorage.setItem(k(key), JSON.stringify(value)); },
      del: async (key) => { localStorage.removeItem(k(key)); },
      close: () => {},
    };
  }
}
