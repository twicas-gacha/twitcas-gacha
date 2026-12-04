// 掲載停止の申請（GitHub の Issue）から、ツイキャスのユーザーIDを取り出して除外リストに追加する。
// Issue の本文は外から来る文字列なので、IDの形が正しいときだけ使う（シェルには渡さない）。
//   使い方: ISSUE_BODY="…" ISSUE_NUMBER=5 node scripts/optout.mjs
//   追加したIDは標準出力に1行ずつ出し、GITHUB_OUTPUT があれば changed=true/false を書く
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "site/data/excluded.json");

// 本文の「ツイキャスのユーザーID」の欄から、IDを1つ取り出す。取り出せなければ null
export function parseId(body) {
  const m = String(body || "").replace(/\r/g, "").match(/###\s*ツイキャスのユーザーID\s*\n+([^\n]*)/);
  if (!m) return null;
  let v = m[1].trim();
  // 配信ページのURLが貼られていてもIDだけにする
  v = v.replace(/^https?:\/\/(www\.)?twitcasting\.tv\//i, "").replace(/[/?#].*$/, "");
  v = v.replace(/^@/, "").trim().toLowerCase();
  // ツイキャスのIDで使える文字だけ（英数字・_・先頭の c: ）。それ以外は受け付けない
  if (!/^(c:)?[a-z0-9_]{1,40}$/.test(v)) return null;
  return v;
}

// 除外リストに入れる形。収録データのIDは「c:」付きのことがあるので、両方入れる
export function variants(id) {
  const bare = id.replace(/^c:/, "");
  return [...new Set([bare, `c:${bare}`])];
}

export async function apply(body, file = FILE) {
  const id = parseId(body);
  if (!id) return { id: null, added: [] };
  let list = [];
  try { list = JSON.parse(await fs.readFile(file, "utf8")); } catch {}
  if (!Array.isArray(list)) list = [];
  const have = new Set(list.map((x) => String(x).toLowerCase().replace(/^@/, "")));
  const added = variants(id).filter((v) => !have.has(v));
  if (added.length) await fs.writeFile(file, JSON.stringify([...list, ...added], null, 2) + "\n");
  return { id, added };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { id, added } = await apply(process.env.ISSUE_BODY);
  if (!id) console.log(`#${process.env.ISSUE_NUMBER || "?"}: ツイキャスのIDを読み取れなかったので、何も追加しなかった`);
  else if (!added.length) console.log(`#${process.env.ISSUE_NUMBER || "?"}: ${id} はすでに除外リストにある`);
  else console.log(`#${process.env.ISSUE_NUMBER || "?"}: 除外リストに追加 ${added.join(", ")}`);
  if (process.env.GITHUB_OUTPUT) await fs.appendFile(process.env.GITHUB_OUTPUT, `changed=${added.length ? "true" : "false"}\nid=${id || ""}\n`);
}
