// カード画像に使うフォントを読み込む
// Google Fonts から、画像に出す文字だけを含んだ小さいフォントを取ってくる

import { readFile } from "node:fs/promises";
import path from "node:path";

const FAMILIES = [
  { name: "Dela Gothic One", css: "Dela+Gothic+One", weight: 400, file: "dela-gothic-one-japanese-400-normal.woff" },
  { name: "Zen Kaku Gothic New", css: "Zen+Kaku+Gothic+New:wght@700", weight: 700, file: "zen-kaku-gothic-new-japanese-700-normal.woff" },
  // 上の2つにない文字（記号や外国語など）の予備
  { name: "Noto Sans JP", css: "Noto+Sans+JP:wght@700", weight: 700, file: null },
];

const memo = new Map();

async function fromGoogle(css, text) {
  const key = css + "|" + text;
  if (memo.has(key)) return memo.get(key);
  const p = (async () => {
    const cssUrl = `https://fonts.googleapis.com/css2?family=${css}&text=${encodeURIComponent(text)}`;
    const sheet = await (await fetch(cssUrl)).text();
    const m = sheet.match(/src: url\((.+?)\) format\('(opentype|truetype)'\)/);
    if (!m) throw new Error("フォントのURLが見つからなかった");
    const res = await fetch(m[1]);
    if (!res.ok) throw new Error(`フォントを取得できなかった: HTTP ${res.status}`);
    return res.arrayBuffer();
  })();
  memo.set(key, p);
  if (memo.size > 200) memo.delete(memo.keys().next().value);
  p.catch(() => memo.delete(key));
  return p;
}

// text: 画像に出す文字すべて
export async function loadFonts(text) {
  const uniq = [...new Set([...text])].join("");
  const fontDir = process.env.FONT_DIR; // 手元で試すとき用（Google Fonts を使わない）
  const out = [];
  for (const f of FAMILIES) {
    try {
      const data = fontDir
        ? f.file && (await readFile(path.join(fontDir, f.file)))
        : await fromGoogle(f.css, uniq);
      if (data) out.push({ name: f.name, data, weight: f.weight, style: "normal" });
    } catch (e) {
      console.warn(`フォント ${f.name} を読み込めなかった: ${e.message}`);
    }
  }
  return out;
}
