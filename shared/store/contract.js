/*
 * 保管庫の窓口の決まり（API.md「2. 保管庫の窓口」）。画面とアプリの部品は、この窓口だけを使う。
 * 窓口の作りは「同期フォルダ」（開発・ユーザーテスト。folder.js）と「Web API」（本番。Azure）の2つで、同じテストに通す。
 * 窓口の形＝Azure の Web API の形：操作の名前をそのまま POST /api/<操作> にし、送るもの・返るものは JSON にできる値だけにする。
 *
 *   site()                    → 組織の設定（../site.js の readSite で確かめた形。テンプレートと DB は名前と id だけ）
 *   template({ id })          → 作業ファイル（.warp）の中身
 *   db({ id })                → 外部の DB の中身（../site.js の readDb で確かめる前の形）
 *   search(query)             → { total, list: [データのリストの行] }（新しい順に上限まで。行の形は rows.js）
 *   versions({ id })          → [{ uploadedAt, uploadedBy }]（古い順）
 *   get({ id, uploadedAt? })  → アップロード形式の JSON そのもの（uploadedAt を省くと最新）
 *   upload({ data, row })     → { id, state: "stored" | "accepted", uploadedAt? }
 *       data：アップロード形式の JSON。row：アプリが計算したデータのリストの行の検索用の列（rows.js の listRow。受け取る側で確かめる）
 *       stored：保存して、検索に出る（本番）。accepted：受け付けた。確かめて検索に出るまで少しかかる（同期フォルダ）
 *
 * 失敗は StoreError（決まった code と、人に見せる message）。中の様子（ファイルの場所・SharePoint のエラーの文）は出さない。
 */
export const OPS = ["site", "template", "db", "search", "versions", "get", "upload"];
export const CODES = ["bad_request", "unauthorized", "forbidden", "not_found", "too_large", "unavailable", "server_error"];
export const STORED = "stored", ACCEPTED = "accepted";

export class StoreError extends Error {
  constructor(code, message) {
    super(message || "保管庫とのやり取りに失敗しました");
    this.name = "StoreError";
    this.code = CODES.includes(code) ? code : "server_error";
  }
}
export const fail = (code, message) => { throw new StoreError(code, message); };

// 窓口の作りが、すべての操作を持っているかを確かめる（作りを差し替えたときの取り違えを早く見つける）
export function checkStore(store) {
  const missing = OPS.filter((op) => typeof store?.[op] !== "function");
  if (missing.length) throw new Error(`保管庫の窓口に、操作 ${missing.join("・")} がありません`);
  return store;
}
