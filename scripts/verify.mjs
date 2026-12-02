// 「直近1か月以内に配信した人だけが収録されているか」を、実際の配信日時で確かめる検証用スクリプト
// 使い方: TWITCAS_CLIENT_ID=xxx TWITCAS_CLIENT_SECRET=yyy node scripts/verify.mjs
//
// 1. 基準の配信ID（data/meta.json）とその前後の配信の作成日時を調べ、1か月前の時刻と比べる
// 2. 収録者のうち「最後の配信IDが小さい（＝条件ぎりぎり）」人と、ランダムに選んだ人について、
//    最後の配信の作成日時を問い合わせ、1か月より前のものが混ざっていないか数える
// 結果は標準出力と、GitHub Actions のまとめ（GITHUB_STEP_SUMMARY）に書く

import { readFile, appendFile } from "node:fs/promises";

const API_BASE = process.env.TWITCAS_API_BASE || "https://apiv2.twitcasting.tv";
const AUTH = "Basic " + Buffer.from(`${process.env.TWITCAS_CLIENT_ID}:${process.env.TWITCAS_CLIENT_SECRET}`).toString("base64");
const INTERVAL_MS = Number(process.env.REQUEST_INTERVAL_MS ?? 3000); // 収集と同時に動くので控えめに
const SAMPLE_LOW = Number(process.env.SAMPLE_LOW || 150);
const SAMPLE_RANDOM = Number(process.env.SAMPLE_RANDOM || 150);
const ACTIVE_MONTHS = Number(process.env.ACTIVE_MONTHS || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;

async function movie(id) {
  const wait = last + INTERVAL_MS - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${API_BASE}/movies/${id}`, { headers: { Accept: "application/json", "X-Api-Version": "2.0", Authorization: AUTH } });
    if (res.status === 429 || res.status >= 500) { await sleep(30000); continue; }
    if (!res.ok) return null;
    const b = await res.json().catch(() => null);
    const t = Number(b?.movie?.created);
    return t > 0 ? t : null;
  }
  return null;
}

const jst = (sec) => new Date(sec * 1000).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });

async function main() {
  const data = JSON.parse(await readFile("site/data/streamers.json", "utf8"));
  const meta = JSON.parse(await readFile("data/meta.json", "utf8"));
  const since = Number(meta.sinceId);
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - ACTIVE_MONTHS);
  const cutoffSec = Math.floor(cutoff.getTime() / 1000);
  const list = data.streamers.filter((s) => s.upd && s.n && s.lm && s.sc >= (data.min ?? 0));
  const lines = [];
  const log = (s = "") => { console.log(s); lines.push(s); };

  log(`## 1か月条件の検証（${jst(Date.now() / 1000)}）`);
  log("");
  log(`- 1か月前の時刻: ${jst(cutoffSec)}`);
  log(`- 基準の配信ID: ${since}（${meta.sinceDay} に求めたもの）`);
  log(`- 収録人数: ${list.length}人`);
  log("");

  // 1. 基準ID付近の配信の日時
  log("### 基準ID付近の配信の作成日時");
  log("| 配信ID | 作成日時 | 1か月前より |");
  log("|---|---|---|");
  for (const off of [-52000, -26000, -13000, -3000, -300, 0, 300, 3000, 13000, 26000]) {
    let t = null, id = since + off;
    for (let k = 0; k < 4 && t == null; k++) { id = since + off + k; t = await movie(id); }
    log(`| ${id} | ${t ? jst(t) : "（見えない）"} | ${t == null ? "-" : t >= cutoffSec ? "新しい" : "**古い**"} |`);
  }
  log("");

  // 2. 収録者の最後の配信の日時
  const byLm = [...list].sort((a, b) => Number(a.lm) - Number(b.lm));
  const low = byLm.slice(0, SAMPLE_LOW);
  const rest = byLm.slice(SAMPLE_LOW);
  const random = [];
  for (let i = 0; i < SAMPLE_RANDOM && rest.length; i++) random.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
  for (const [label, group] of [["最後の配信IDが小さい順（条件ぎりぎりの人）", low], ["ランダムに選んだ人", random]]) {
    let ok = 0, old = 0, unknown = 0, oldest = null;
    const olds = [];
    for (const s of group) {
      const t = await movie(s.lm);
      if (t == null) unknown++;
      else if (t >= cutoffSec) ok++;
      else { old++; olds.push(`${s.sid}（${jst(t)}）`); }
      if (t != null && (oldest == null || t < oldest)) oldest = t;
    }
    log(`### ${label} ${group.length}人`);
    log(`- 1か月以内: **${ok}人** / 1か月より前: **${old}人** / 日時が見えない（非公開・削除など）: ${unknown}人`);
    if (oldest) log(`- いちばん古い最後の配信: ${jst(oldest)}`);
    if (olds.length) log(`- 1か月より前だった人（先頭10人）: ${olds.slice(0, 10).join("、")}`);
    log("");
  }

  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
