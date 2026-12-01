// 共有用ページ・カード画像で使う共通の処理
// ガチャ本体（GitHub Pages）の収録データを読み、配信者のカード情報を返す

export const SITE = process.env.SITE_URL || "https://twicas-gacha.github.io/twitcas-gacha/";
const DATA_URL = process.env.DATA_URL || SITE + "data/streamers.json";

// サイトと同じレア度の決め方（サポーター数の順位の割合）
export const RARITIES = [
  { k: "LR", top: 0.01 },
  { k: "UR", top: 0.04 },
  { k: "SSR", top: 0.12 },
  { k: "SR", top: 0.3 },
  { k: "R", top: 0.6 },
  { k: "N", top: 1 },
];
export const RARITY_KEYS = RARITIES.map((r) => r.k);

let cache = null; // { at, byId, total }
const CACHE_MS = 10 * 60 * 1000;

// 収録データを読み込む（10分間は使い回す）
export async function loadStreamers() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const res = await fetch(DATA_URL, { headers: { "User-Agent": "twicas-gacha-share" } });
  if (!res.ok) {
    if (cache) return cache; // 読めなかったときは前のデータで続ける
    throw new Error(`収録データを読めなかった: HTTP ${res.status}`);
  }
  const data = await res.json();
  const min = Number(data.min ?? 0);
  const cats = data.categories || {};
  const list = (data.streamers || []).filter((s) => s.upd && s.n && s.sc >= min).sort((a, b) => b.sc - a.sc);
  const n = list.length;
  const byId = new Map();
  let ri = 0;
  list.forEach((s, i) => {
    while (ri < RARITIES.length - 1 && i >= Math.max(Math.round(RARITIES[ri].top * n), ri + 1)) ri++;
    const c = cats[s.cat];
    byId.set(String(s.id), {
      id: String(s.id),
      sid: s.sid,
      name: s.n,
      img: s.img,
      sc: s.sc,
      lv: s.lv ?? 0,
      rarity: RARITIES[ri].k,
      no: i + 1,
      genre: c ? (c.sn && c.sn !== c.mn ? `${c.mn}・${c.sn}` : c.mn) : "",
    });
  });
  cache = { at: Date.now(), byId, total: n };
  return cache;
}

export async function findStreamer(id) {
  const { byId, total } = await loadStreamers();
  return { card: byId.get(String(id)) || null, total };
}

// サイトと同じく、小さいアイコンURLを大きいサイズに置き換える
export function hiRes(url) {
  if (!url) return "";
  return url
    .replace(/(pbs\.twimg\.com\/profile_images\/.+)_(normal|bigger|mini)(\.\w+)$/, "$1_400x400$3")
    .replace(/(googleusercontent\.com\/.+)=s\d+(-c)?$/, "$1=s400-c")
    .replace(/^https:\/\/[^/]+\/image3s\/(img-twitcasting\.s3[^/]*\.amazonaws\.com\/.+)_64(\.\w+)$/, "https://$1_256$2");
}

export const fmt = (n) => Number(n || 0).toLocaleString("ja-JP");

export const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// 共有用ページの URL を作る（クエリはレア度だけ。引いたときのレア度を画像にも使う）
export function cleanRarity(r) {
  const k = String(r || "").toUpperCase();
  return RARITY_KEYS.includes(k) ? k : null;
}
