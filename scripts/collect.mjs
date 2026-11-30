// ツイキャス配信者を収集して site/data/streamers.json に貯めるスクリプト
// 使い方: TWITCAS_CLIENT_ID=xxx TWITCAS_CLIENT_SECRET=yyy node scripts/collect.mjs
//
// 1回の実行でやること
//   1. 配信中カテゴリ一覧を取得（カテゴリ名の対応表を更新）
//   2. おすすめ・新着・各カテゴリの配信中ライブを検索して、新しい配信者を見つける
//   3. 新しい配信者と、情報が古い既存配信者のサポーター数などを更新する
//   4. 掲載停止リスト（site/data/excluded.json）に載っている配信者を除外して保存
//
// レート制限（60秒に60回）を守るため、リクエストの間に待ち時間を入れている。

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = path.join(ROOT, "site/data/streamers.json");
const EXCLUDE_FILE = path.join(ROOT, "site/data/excluded.json");

const API_BASE = process.env.TWITCAS_API_BASE || "https://apiv2.twitcasting.tv";
const CLIENT_ID = process.env.TWITCAS_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITCAS_CLIENT_SECRET;
const MAX_REQUESTS = Number(process.env.MAX_REQUESTS || 400); // 1回の実行で使うリクエスト上限
const INTERVAL_MS = Number(process.env.REQUEST_INTERVAL_MS ?? 1100); // 60回/60秒を超えない間隔
const REFRESH_AFTER_DAYS = Number(process.env.REFRESH_AFTER_DAYS || 7); // この日数より古い情報は更新
const PROFILE_MAX = 100; // 紹介文は長すぎるとデータが重くなるので切り詰める

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("TWITCAS_CLIENT_ID と TWITCAS_CLIENT_SECRET を環境変数で指定してください");
  process.exit(1);
}

const AUTH = "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
let requestCount = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class BudgetExceeded extends Error {}

async function api(pathname, params = {}) {
  if (requestCount >= MAX_REQUESTS) throw new BudgetExceeded();
  const url = new URL(pathname, API_BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (requestCount > 0) await sleep(INTERVAL_MS);
    requestCount++;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "X-Api-Version": "2.0", Authorization: AUTH },
    });
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) {
      // レート超過やサーバー側エラーは、リセット時刻まで待って再試行
      const reset = Number(res.headers.get("X-RateLimit-Reset"));
      const wait = reset ? Math.max(1000, reset * 1000 - Date.now() + 500) : 10000;
      console.warn(`HTTP ${res.status} ${url.pathname} → ${Math.round(wait / 1000)}秒待って再試行`);
      await sleep(Math.min(wait, 70000));
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = body?.error?.code;
      if (code === 2000) { // レート制限
        await sleep(61000);
        continue;
      }
      throw new Error(`API error ${res.status} ${url.pathname}: ${JSON.stringify(body)}`);
    }
    return body;
  }
  throw new Error(`再試行しても失敗: ${url.pathname}`);
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

function trim(text, max) {
  if (!text) return "";
  const s = String(text).replace(/\s+/g, " ").trim();
  return [...s].length > max ? [...s].slice(0, max).join("") + "…" : s;
}

function applyUser(rec, user) {
  rec.sid = user.screen_id;
  rec.n = user.name;
  rec.img = user.image;
  rec.p = trim(user.profile, PROFILE_MAX);
  rec.lv = user.level ?? rec.lv ?? 0;
}

async function main() {
  const now = new Date().toISOString();
  const data = await readJson(DATA_FILE, { updated: null, categories: {}, streamers: [] });
  const excludedList = await readJson(EXCLUDE_FILE, []);
  const excluded = new Set(excludedList.map((x) => String(x).toLowerCase().replace(/^@/, "")));
  const isExcluded = (rec) =>
    excluded.has(String(rec.id).toLowerCase()) || excluded.has(String(rec.sid || "").toLowerCase());

  const byId = new Map(data.streamers.map((s) => [s.id, s]));
  const newIds = [];
  // categories: { サブカテゴリID: { m: メインカテゴリID, mn: メインカテゴリ名, sn: サブカテゴリ名 } }
  const categories = data.categories || {};

  const ingest = (movies = []) => {
    for (const { movie, broadcaster } of movies) {
      if (!broadcaster?.id) continue;
      let rec = byId.get(broadcaster.id);
      if (!rec) {
        rec = { id: broadcaster.id, sc: 0, seen: now, upd: null };
        byId.set(rec.id, rec);
        newIds.push(rec.id);
      }
      applyUser(rec, broadcaster);
      if (movie?.category) rec.cat = movie.category;
    }
  };

  try {
    // 1. カテゴリ一覧
    const cats = await api("/categories", { lang: "ja" });
    const subIds = [];
    for (const c of cats?.categories || []) {
      for (const sc of c.sub_categories || []) {
        categories[sc.id] = { m: c.id, mn: c.name, sn: sc.name };
        if (sc.count > 0) subIds.push(sc.id);
      }
    }

    // 2. 配信中ライブを検索
    ingest((await api("/search/lives", { type: "recommend", lang: "ja", limit: 100 }))?.movies);
    ingest((await api("/search/lives", { type: "new", lang: "ja", limit: 100 }))?.movies);
    // カテゴリはリクエスト予算の半分までに抑え、毎回違う順で回して偏りを減らす
    subIds.sort(() => Math.random() - 0.5);
    for (const sub of subIds.slice(0, Math.floor(MAX_REQUESTS / 2))) {
      ingest((await api("/search/lives", { type: "category", context: sub, lang: "ja", limit: 100 }))?.movies);
    }
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
  }

  // 3. サポーター数の取得・更新（新顔を優先、その次に情報が古い順）
  const staleBefore = Date.now() - REFRESH_AFTER_DAYS * 86400000;
  const queue = [
    ...newIds,
    ...[...byId.values()]
      .filter((s) => !newIds.includes(s.id) && (!s.upd || Date.parse(s.upd) < staleBefore))
      .sort((a, b) => (a.upd || "").localeCompare(b.upd || ""))
      .map((s) => s.id),
  ];
  let refreshed = 0;
  let removed = 0;
  try {
    for (const id of queue) {
      const rec = byId.get(id);
      if (isExcluded(rec)) continue;
      const res = await api(`/users/${encodeURIComponent(id)}`);
      if (res === null) { // 退会などで見つからない
        byId.delete(id);
        removed++;
        continue;
      }
      applyUser(rec, res.user);
      rec.sc = res.supporter_count ?? 0;
      rec.upd = new Date().toISOString();
      refreshed++;
    }
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
  }

  // 4. 除外して保存（サポーター数が未取得の新顔もファイルには残し、次回更新する。サイト側では upd が無い人は出さない）
  const streamers = [...byId.values()]
    .filter((s) => !isExcluded(s))
    .sort((a, b) => b.sc - a.sc || a.id.localeCompare(b.id));
  const out = { updated: now, categories, streamers };
  await writeFile(DATA_FILE, JSON.stringify(out));

  const excludedCount = byId.size - streamers.length;
  console.log(
    `収録 ${streamers.length}人（新規 ${newIds.length} / 更新 ${refreshed} / 削除 ${removed} / 除外 ${excludedCount}） リクエスト ${requestCount}回`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
