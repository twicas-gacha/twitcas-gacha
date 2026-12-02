// ツイキャス配信者を収集して site/data/streamers.json に貯めるスクリプト
// 使い方: TWITCAS_CLIENT_ID=xxx TWITCAS_CLIENT_SECRET=yyy node scripts/collect.mjs
//
// 収録する条件（すべて満たす人だけ）
//   - サポーター数が MIN_SUPPORTERS（既定50）人以上
//   - 直近 ACTIVE_MONTHS（既定1）か月以内に1回以上配信している
//
// 「直近1か月以内に配信したか」の判定:
//   ツイキャスの配信（ムービー）IDは時間とともに増えていく。そこで、ちょうど1か月前の配信IDを
//   二分探索で1日1回だけ求めておき（基準ID）、各配信者の「最後の配信ID」がそれ以上かどうかで判定する。
//   これで1人ごとに配信日を問い合わせる必要がない。
//
// 1回の実行でやること
//   1. 配信中カテゴリ一覧と、おすすめの配信中ライブを取得
//   2. 1か月前の基準IDを求める（その日まだ求めていなければ）
//   3. まだ最後の配信IDを確認していない収録済みの人がいれば、新しい候補探しを休んで確認を優先する
//      いなければ、新着・カテゴリ別の配信中ライブと「サポートしている人」の一覧から候補を探す
//   4. 最後の配信が基準より古くなった人を外す
//   5. 候補・未確認の人・情報が古い人のサポーター数と最後の配信IDを調べ、条件を満たす人だけ収録する
//   6. 掲載停止リスト（site/data/excluded.json）に載っている配信者を除外して保存
//
// 条件を満たさなかった人の情報は公開データに残さない。
// 同じ人を何度も調べないよう、IDを短いハッシュにしたものだけを data/checked.json に記録する。

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = path.join(ROOT, "site/data/streamers.json");
const EXCLUDE_FILE = path.join(ROOT, "site/data/excluded.json");
const PENDING_FILE = path.join(ROOT, "data/pending.json"); // まだ調べていない候補のID
const CHECKED_FILE = path.join(ROOT, "data/checked.json"); // 条件外だった人（IDのハッシュと確認日）
const META_FILE = path.join(ROOT, "data/meta.json"); // 1か月前の基準IDなど

const API_BASE = process.env.TWITCAS_API_BASE || "https://apiv2.twitcasting.tv";
const CLIENT_ID = process.env.TWITCAS_CLIENT_ID;
const CLIENT_SECRET = process.env.TWITCAS_CLIENT_SECRET;
const MIN_SUPPORTERS = Number(process.env.MIN_SUPPORTERS || 50); // 収録するサポーター数の下限
const ACTIVE_MONTHS = Number(process.env.ACTIVE_MONTHS || 1); // 直近何か月以内に配信した人を収録するか
const MAX_REQUESTS = Number(process.env.MAX_REQUESTS || 500); // 1回の実行で使うリクエスト上限
const MAX_CATEGORY_SEARCHES = Number(process.env.MAX_CATEGORY_SEARCHES || 60); // カテゴリ検索の上限
const MAX_SUPPORTING_REQUESTS = Number(process.env.MAX_SUPPORTING_REQUESTS || 60); // サポート一覧取得の上限
const SUPPORTING_PAGES = Number(process.env.SUPPORTING_PAGES || 3); // 1人あたり何ページ（20人/ページ）たどるか
const INTERVAL_MS = Number(process.env.REQUEST_INTERVAL_MS ?? 1100); // 60回/60秒を超えない間隔
const SUPPORTING_INTERVAL_MS = Number(process.env.SUPPORTING_INTERVAL_MS ?? 2100); // サポート一覧は30回/60秒
const REFRESH_AFTER_DAYS = Number(process.env.REFRESH_AFTER_DAYS || 7); // 収録済みの人の情報を更新する間隔
const RECRAWL_AFTER_DAYS = Number(process.env.RECRAWL_AFTER_DAYS || 30); // サポート一覧をたどり直す間隔
const RECHECK_AFTER_DAYS = Number(process.env.RECHECK_AFTER_DAYS || 30); // 条件外だった人を調べ直す間隔
const MAX_MINUTES = Number(process.env.MAX_MINUTES || 0); // 1回の実行の最大時間（分）。0なら時間では止めない
const PENDING_TARGET = Number(process.env.PENDING_TARGET || 1500); // 未調査の候補がこれ以上あれば、新しい候補探しを休んで調査に回す
const PROFILE_MAX = 100; // 紹介文は長すぎるとデータが重くなるので切り詰める
const STARTED_AT = Date.now();

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("TWITCAS_CLIENT_ID と TWITCAS_CLIENT_SECRET を環境変数で指定してください");
  process.exit(1);
}

const AUTH = "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");
let requestCount = 0;
let lastRequestAt = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

class BudgetExceeded extends Error {}

// soft: true のときは 4xx を null として返す（非公開・削除済みの配信の確認用）
async function api(pathname, params = {}, { interval = INTERVAL_MS, soft = false } = {}) {
  if (requestCount >= MAX_REQUESTS) throw new BudgetExceeded();
  if (MAX_MINUTES && Date.now() - STARTED_AT > MAX_MINUTES * 60000) throw new BudgetExceeded();
  const url = new URL(pathname, API_BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; attempt < 3; attempt++) {
    const waitMs = lastRequestAt + interval - Date.now();
    if (waitMs > 0) await sleep(waitMs);
    lastRequestAt = Date.now();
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
      if (soft && res.status < 500) return null;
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

const idHash = (id) => createHash("sha256").update(String(id)).digest("hex").slice(0, 12);

function applyUser(rec, user) {
  rec.sid = user.screen_id;
  rec.n = user.name;
  rec.img = user.image;
  rec.p = trim(user.profile, PROFILE_MAX);
  rec.lv = user.level ?? rec.lv ?? 0;
  if (user.last_movie_id) rec.lm = String(user.last_movie_id);
}

// 指定したID付近で実在する配信を探して { id, t(作成日時・秒) } を返す。見つからなければ null
async function probeMovie(id) {
  for (let k = 0; k < 6; k++) {
    const res = await api(`/movies/${id + k}`, {}, { soft: true });
    const m = res?.movie;
    if (m?.created) return { id: Number(m.id), t: Number(m.created) };
  }
  return null;
}

// 配信の作成日時（秒）を返す。非公開・削除済みなどで見えなければ null
async function movieTime(id) {
  const res = await api(`/movies/${id}`, {}, { soft: true });
  const t = Number(res?.movie?.created);
  return t > 0 ? t : null;
}

// 実在が分かっている配信ID（昇順）を手がかりに、cutoffSec をはさむ2つの配信IDを二分探索で求める。
// known: { id, t? }[]（t が分かっているものは問い合わせない）
// 返り値: { before: cutoff より前の最後の配信ID（なければ null）, after: cutoff 以降の最初の配信ID } / 求められなければ null
async function bracketFromKnown(known, cutoffSec) {
  const cands = [...known].sort((a, b) => a.id - b.id);
  let left = 0;
  let right = cands.length; // [left, right) の中で「cutoff 以降の最初の位置」を探す
  let misses = 0;
  while (left < right) {
    const mid = (left + right) >> 1;
    const c = cands[mid];
    const t = c.t ?? (await movieTime(c.id));
    if (t == null) {
      // 見えない配信は候補から外して探し直す。何度も続くときは諦める
      if (++misses > 15) return null;
      cands.splice(mid, 1);
      right--;
      continue;
    }
    c.t = t;
    if (t >= cutoffSec) right = mid;
    else left = mid + 1;
  }
  if (left >= cands.length) return null;
  return { before: left > 0 ? cands[left - 1].id : null, after: cands[left].id };
}

// （予備）IDを当てずっぽうに試して二分探索する方法。hi は cutoff 以降の配信ID
async function findSinceId(lo, hi, cutoffSec) {
  let misses = 0;
  while (hi - lo > 20) {
    const mid = Math.floor((lo + hi) / 2);
    const p = await probeMovie(mid);
    if (!p) {
      // 付近に見える配信がない。何度も続くときは探索を諦める
      if (++misses > 5) return null;
      lo = mid;
      continue;
    }
    if (p.t >= cutoffSec) hi = Math.min(hi, p.id);
    else lo = Math.max(lo, p.id);
  }
  return hi;
}

async function main() {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const data = await readJson(DATA_FILE, { updated: null, categories: {}, streamers: [] });
  const excludedList = await readJson(EXCLUDE_FILE, []);
  const excluded = new Set(excludedList.map((x) => String(x).toLowerCase().replace(/^@/, "")));
  const isExcluded = (id, sid) =>
    excluded.has(String(id).toLowerCase()) || excluded.has(String(sid || "").toLowerCase());
  const meta = await readJson(META_FILE, {});

  // 条件外だった人: { IDのハッシュ: 確認日 }
  const checked = await readJson(CHECKED_FILE, {});
  const reject = (id) => { checked[idHash(id)] = today; };
  // 収録済み（条件を満たして情報を取得済み）の配信者。条件を変えたときに満たさなくなった人はここで外す
  const byId = new Map();
  for (const s of data.streamers) {
    if (!s.upd) continue;
    if (s.sc >= MIN_SUPPORTERS) byId.set(s.id, s);
    else reject(s.id);
  }
  // まだ調べていない候補: { id: カテゴリID or "" }。旧形式で streamers.json に残っていた未取得の人も候補に戻す
  const pending = new Map(Object.entries(await readJson(PENDING_FILE, {})));
  for (const s of data.streamers) if (!s.upd && !pending.has(s.id)) pending.set(s.id, s.cat || "");
  const recheckBefore = Date.now() - RECHECK_AFTER_DAYS * DAY;
  const recentlyRejected = (id) => {
    const t = checked[idHash(id)];
    return t && Date.parse(t) > recheckBefore;
  };

  // 1か月前の時刻
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - ACTIVE_MONTHS);
  const cutoffSec = Math.floor(cutoff.getTime() / 1000);
  // 基準IDは1日1回求めれば足りる。ただし範囲を絞りきれなかったとき（exact でない）は毎回求め直す
  let sinceId = meta.sinceDay === today && meta.months === ACTIVE_MONTHS && meta.exact !== false ? Number(meta.sinceId) : null;
  // 配信IDは時間どおりに並んでいないことがある（数万IDで2週間進む区間もあった）。
  // そのため判定は「最後の配信の日時（lt）」で行い、日時が見えない配信（非公開など）のときだけ
  // 配信IDの基準（厳しめ）で判定する。looseId は「確実に1か月より前」と分かっている配信ID（候補探しの足切り用）
  let looseId = sinceId != null && meta.looseId ? Number(meta.looseId) : null;
  const isRecent = (lm) => sinceId == null || Number(lm) >= sinceId;
  const isRecentAt = (lm, lt) => (lt ? lt >= cutoffSec : isRecent(lm));
  const maybeRecent = (lm) => looseId == null || Number(lm) > looseId;

  // 配信IDだけで判定していた時期（12/1〜）に条件外とした人は、日時で判定し直せるように記録を消す（1回だけ）
  if (!meta.timeBased) {
    let cleared = 0;
    for (const [k, d] of Object.entries(checked)) if (d >= "2026-12-01") { delete checked[k]; cleared++; }
    meta.timeBased = today;
    console.log(`配信日時での判定に切り替え: 12/1以降の条件外の記録 ${cleared}件を消した`);
  }

  // categories: { サブカテゴリID: { m: メインカテゴリID, mn: メインカテゴリ名, sn: サブカテゴリ名 } }
  const categories = data.categories || {};
  let foundLive = 0;
  let foundCrawl = 0;
  let newestMovie = null; // 見つかった中で一番新しい配信 { id, t }
  const liveMovies = []; // 配信中の枠として見つかった配信 { id, t }（作成日時が分かっている）

  const addCandidate = (id, cat) => {
    if (!id || isExcluded(id)) return false;
    const rec = byId.get(id);
    if (rec) {
      if (cat) rec.cat = cat; // 配信中に見つかったら最新のカテゴリに更新
      return false;
    }
    if (recentlyRejected(id)) return false;
    if (pending.has(id)) {
      if (cat) pending.set(id, cat);
      return false;
    }
    pending.set(id, cat || "");
    return true;
  };
  const ingest = (movies = []) => {
    for (const { movie, broadcaster } of movies) {
      if (!broadcaster?.id) continue;
      if (movie?.id && movie?.created) {
        const m = { id: Number(movie.id), t: Number(movie.created) };
        liveMovies.push(m);
        if (!newestMovie || m.id > newestMovie.id) newestMovie = m;
      }
      // いま配信中なので、収録済みの人の最後の配信IDと日時をその場で更新できる
      const rec = byId.get(broadcaster.id);
      if (rec && movie?.id) {
        rec.lm = String(movie.id);
        if (movie.created) {
          rec.lt = Number(movie.created);
          delete rec.lth;
        }
      }
      if (addCandidate(broadcaster.id, movie?.category)) foundLive++;
    }
  };

  // 最後の配信IDをまだ確認していない収録済みの人
  const unverified = () => [...byId.values()].filter((s) => !s.lm);

  try {
    // 1. カテゴリ一覧と、おすすめの配信中ライブ
    const cats = await api("/categories", { lang: "ja" });
    const subIds = [];
    for (const c of cats?.categories || []) {
      for (const sc of c.sub_categories || []) {
        categories[sc.id] = { m: c.id, mn: c.name, sn: sc.name };
        if (sc.count > 0) subIds.push(sc.id);
      }
    }
    ingest((await api("/search/lives", { type: "recommend", lang: "ja", limit: 100 }))?.movies);

    // 2. 1か月前の基準ID（1日1回）
    if (sinceId == null) {
      // まず、実在が分かっている配信ID（配信中の枠と、収録済みの人の最後の配信）を手がかりに探す
      const known = new Map();
      for (const m of liveMovies) known.set(m.id, m);
      for (const s of byId.values()) if (s.lm && !known.has(Number(s.lm))) known.set(Number(s.lm), { id: Number(s.lm) });
      let found = null;
      let how = "";
      let exact = true;
      const br = await bracketFromKnown(known.values(), cutoffSec);
      if (br) {
        if (br.before == null || br.after - br.before <= 20) {
          found = br.after;
          how = `実在する配信ID ${known.size}件から`;
        } else {
          // 2つの間をさらに絞り込む。絞り込めなければ、外しすぎないように古いほう寄りにする
          found = await findSinceId(br.before, br.after, cutoffSec);
          how = found ? `実在する配信ID ${known.size}件から範囲を絞って` : `実在する配信ID ${known.size}件から（範囲は広め）`;
          if (!found) {
            found = br.before + 1;
            exact = false;
          }
        }
      }
      // だめなら、IDを当てずっぽうに試す方法で探す
      if (!found && newestMovie) {
        const lo = meta.months === ACTIVE_MONTHS ? Number(meta.sinceId) || 1 : 1;
        found = await findSinceId(Math.min(lo, newestMovie.id), newestMovie.id, cutoffSec);
        how = "IDを試す方法で";
      }
      if (found) {
        sinceId = found;
        looseId = br?.before ?? null;
        meta.sinceId = String(found);
        meta.looseId = looseId == null ? null : String(looseId);
        meta.sinceDay = today;
        meta.months = ACTIVE_MONTHS;
        meta.exact = exact;
        console.log(`${ACTIVE_MONTHS}か月前の基準配信ID: ${found}（${how}求めた）`);
      } else {
        console.warn(`基準配信IDが求められなかったため、今回は配信時期での判定を見送る（配信中の枠 ${liveMovies.length}件）`);
      }
    }

    // 3. 未確認の人がいなければ、新しい候補を探す
    if (unverified().length === 0) {
      ingest((await api("/search/lives", { type: "new", lang: "ja", limit: 100 }))?.movies);
      subIds.sort(() => Math.random() - 0.5);
      for (const sub of subIds.slice(0, MAX_CATEGORY_SEARCHES)) {
        ingest((await api("/search/lives", { type: "category", context: sub, lang: "ja", limit: 100 }))?.movies);
      }

      // サポートしている人をたどる（まだたどっていない人を優先、その中ではサポーターが多い順）
      const recrawlBefore = Date.now() - RECRAWL_AFTER_DAYS * DAY;
      const crawlQueue = [...byId.values()]
        .filter((s) => !s.cr || Date.parse(s.cr) < recrawlBefore)
        .sort((a, b) => (a.cr ? 1 : 0) - (b.cr ? 1 : 0) || b.sc - a.sc);
      let supportingRequests = 0;
      // 未調査の候補が十分たまっているときは、たどるのを休んで調査を優先する
      const crawlLimit = pending.size >= PENDING_TARGET ? 0 : MAX_SUPPORTING_REQUESTS;
      crawl: for (const s of crawlQueue) {
        if (supportingRequests >= crawlLimit) break;
        for (let page = 0; page < SUPPORTING_PAGES; page++) {
          if (supportingRequests >= crawlLimit) break crawl;
          supportingRequests++;
          const res = await api(`/users/${encodeURIComponent(s.id)}/supporting`, { offset: page * 20, limit: 20 }, { interval: SUPPORTING_INTERVAL_MS });
          const list = res?.supporting || [];
          for (const u of list) {
            // 一度も配信していない人や、最後の配信が確実に1か月より前の人は候補にしない（細かい判定は日時で行う）
            if (u?.last_movie_id && maybeRecent(u.last_movie_id) && addCandidate(u.id, "")) foundCrawl++;
          }
          if (list.length < 20) break;
        }
        s.cr = now;
      }
    }
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
  }

  // 4. 最後の配信が1か月より前になった人を外す（問い合わせ不要。日時が分かる人は日時で、分からない人は配信IDで）
  let removed = 0;
  for (const s of [...byId.values()]) {
    const stale = s.lt ? s.lt < cutoffSec : sinceId != null && s.lm && !isRecent(s.lm);
    if (stale) {
      byId.delete(s.id);
      reject(s.id);
      removed++;
    }
  }

  // 最後の配信の日時を調べる（見えない配信なら null）。同じ配信の日時が分かっていれば問い合わせない
  const lastMovieTime = async (lm, rec) => {
    if (rec && rec.lm === String(lm) && rec.lt) return rec.lt;
    if (rec && rec.lm === String(lm) && rec.lth) return null;
    return movieTime(lm);
  };
  const setTime = (rec, t) => {
    if (t) { rec.lt = t; delete rec.lth; }
    else { delete rec.lt; rec.lth = 1; } // 日時が見えない配信（配信IDで判定する）
  };

  // 5. 候補・未確認の人・最後の配信日時が未記録の人・情報が古い人を調べる
  const staleBefore = Date.now() - REFRESH_AFTER_DAYS * DAY;
  const queue = [
    ...[...pending.keys()].map((id) => ({ id, kind: "new" })),
    ...unverified().map((s) => ({ id: s.id, kind: "member" })),
    // 日時がまだ記録されていない人は、配信の日時だけ調べる（1人1回の問い合わせ）
    ...[...byId.values()].filter((s) => s.lm && !s.lt && !s.lth).map((s) => ({ id: s.id, kind: "time" })),
    ...[...byId.values()]
      .filter((s) => s.lm && Date.parse(s.upd) < staleBefore)
      .sort((a, b) => a.upd.localeCompare(b.upd))
      .map((s) => ({ id: s.id, kind: "member" })),
  ];
  let added = 0;
  let rejected = 0;
  let refreshed = 0;
  let timed = 0;
  try {
    for (const { id, kind } of queue) {
      if (kind === "time") {
        const rec = byId.get(id);
        if (!rec || rec.lt || rec.lth) continue;
        const t = await movieTime(rec.lm);
        setTime(rec, t);
        timed++;
        if (!isRecentAt(rec.lm, rec.lt)) { // 実は1か月より前だった
          byId.delete(id);
          reject(id);
          removed++;
        }
        continue;
      }
      const res = await api(`/users/${encodeURIComponent(id)}`);
      const user = res?.user;
      const sc = res?.supporter_count ?? 0;
      const rec = byId.get(id);
      const basic = user && !isExcluded(user.id, user.screen_id) && sc >= MIN_SUPPORTERS && user.last_movie_id;
      // サポーター数などの条件を満たす人だけ、最後の配信の日時を調べる
      const t = basic ? await lastMovieTime(user.last_movie_id, rec) : null;
      const ok = basic && isRecentAt(user.last_movie_id, t);
      if (kind === "new") {
        const cat = pending.get(id);
        pending.delete(id);
        if (!ok) {
          reject(id);
          rejected++;
          continue;
        }
        const nrec = { id: user.id, sc, seen: now, upd: now };
        applyUser(nrec, user);
        setTime(nrec, t);
        if (cat) nrec.cat = cat;
        byId.set(nrec.id, nrec);
        added++;
      } else {
        if (!ok) { // 退会・サポーター減少・1か月以上配信なしなどで条件を満たさなくなった
          byId.delete(id);
          if (user) reject(id);
          removed++;
          continue;
        }
        applyUser(rec, user);
        setTime(rec, t);
        rec.sc = sc;
        rec.upd = now;
        refreshed++;
      }
    }
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
  }

  // 6. 除外して保存
  const streamers = [...byId.values()]
    .filter((s) => !isExcluded(s.id, s.sid))
    .sort((a, b) => b.sc - a.sc || a.id.localeCompare(b.id));
  const out = { updated: now, min: MIN_SUPPORTERS, months: ACTIVE_MONTHS, categories, streamers };
  await writeFile(DATA_FILE, JSON.stringify(out));
  await mkdir(path.dirname(PENDING_FILE), { recursive: true });
  await writeFile(PENDING_FILE, JSON.stringify(Object.fromEntries(pending)));
  await writeFile(CHECKED_FILE, JSON.stringify(checked));
  await writeFile(META_FILE, JSON.stringify(meta));

  const left = streamers.filter((s) => !s.lm).length;
  const noTime = streamers.filter((s) => !s.lt && !s.lth).length;
  console.log(
    `収録 ${streamers.length}人（追加 ${added} / 更新 ${refreshed} / 削除 ${removed} / 配信時期の未確認 ${left}人 / 日時の記録 ${timed}人・未記録 ${noTime}人）` +
      ` 候補 配信中から${foundLive}人・サポート一覧から${foundCrawl}人 / 条件外 ${rejected}人 / 未調査 ${pending.size}人` +
      ` リクエスト ${requestCount}回`
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
