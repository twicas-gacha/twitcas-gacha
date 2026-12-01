// 引いたカードの共有用画像（1200×630）を作る
import { ImageResponse } from "@vercel/og";
import { hiRes, fmt } from "./core.js";
import { loadFonts } from "./fonts.js";

// 要素を作る小さな関数（React を使わずに satori の形で書く）
const h = (type, style, ...children) => {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  return { type, props: { style, children: kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : kids } };
};
const imgEl = (src, style) => ({ type: "img", props: { src, style } });

const INK = "#211d4f";
const SIGNAL = "#2fc6e0";
const HI = "#ffd23f";
const RARITY_STYLE = {
  N: { frame: "#8f93a8", badge: "#8f93a8", text: "#ffffff" },
  R: { frame: "#3f8cff", badge: "#3f8cff", text: "#ffffff" },
  SR: { frame: "#9a5cff", badge: "#9a5cff", text: "#ffffff" },
  SSR: { frame: "#f0a800", badge: "#f0a800", text: "#ffffff", tint: "linear-gradient(180deg, #fff6d6 0%, #ffffff 45%)" },
  UR: { frame: "linear-gradient(135deg, #ff3d8b, #ffd23f, #2fc6e0, #9a5cff)", badge: "linear-gradient(135deg, #ff3d8b, #9a5cff)", text: "#ffffff", tint: "linear-gradient(180deg, #ffe8f2 0%, #ffffff 45%)" },
  LR: { frame: HI, badge: HI, text: INK, dark: true, glow: "0 0 60px rgba(255, 210, 63, 0.75)" },
};
const HEADLINE_COLOR = { N: "#c9cbe0", R: "#7fb0ff", SR: "#c3a2ff", SSR: "#ffc83a", UR: "#ff7ab3", LR: HI };

// アイコン画像を取ってきて data URL にする（だめなら null）
async function fetchIcon(url) {
  for (const u of [hiRes(url), url].filter((v, i, a) => v && a.indexOf(v) === i)) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(u, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 twicas-gacha-share" } });
      clearTimeout(timer);
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !/image\/(jpeg|jpg|png|gif)/.test(type)) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      return `data:${type.split(";")[0]};base64,${buf.toString("base64")}`;
    } catch {
      // 次の候補へ
    }
  }
  return null;
}

// 名前が長すぎるときに切り詰める
const cut = (s, max) => ([...s].length > max ? [...s].slice(0, max - 1).join("") + "…" : s);

export async function renderCardImage(card, rarity) {
  const st = RARITY_STYLE[rarity] || RARITY_STYLE.N;
  const name = cut(card.name, 22);
  const shortName = cut(card.name, 10);
  const scText = fmt(card.sc);
  const icon = await fetchIcon(card.img);
  const initial = [...card.name][0] || "?";

  const cardW = 380;
  const inner = cardW - 16;
  const iconSize = inner - 36;

  const badge = h("div", {
    display: "flex", padding: "2px 14px", borderRadius: 10, background: st.badge, color: st.text,
    fontFamily: "Dela Gothic One", fontSize: 26,
  }, rarity);

  const iconBox = icon
    ? imgEl(icon, { width: iconSize, height: iconSize, borderRadius: 16, objectFit: "cover" })
    : h("div", {
        width: iconSize, height: iconSize, borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "center",
        background: "linear-gradient(135deg, #6c63d9, #2fc6e0)", color: "#fff", fontFamily: "Dela Gothic One", fontSize: 150,
      }, initial);

  const cardInner = h("div", {
    display: "flex", flexDirection: "column", width: inner, borderRadius: 20, padding: "18px 18px 22px",
    background: st.dark ? "linear-gradient(160deg, #2b2668, #120f33)" : st.tint || "#ffffff",
    color: st.dark ? "#ffffff" : INK,
  },
    h("div", { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
      h("div", { display: "flex", fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 28, maxWidth: iconSize - 90, overflow: "hidden", whiteSpace: "nowrap" }, shortName),
      badge),
    iconBox,
    h("div", { display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 14 },
      h("div", { display: "flex", flexShrink: 0, whiteSpace: "nowrap", fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 18, opacity: 0.7, paddingBottom: 6, marginRight: 10 }, "サポーター"),
      h("div", { display: "flex", alignItems: "flex-end" },
        h("div", { display: "flex", fontFamily: "Dela Gothic One", fontSize: scText.length > 6 ? 34 : 44, lineHeight: 1 }, scText),
        h("div", { display: "flex", fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 20, marginLeft: 6, paddingBottom: 4 }, "人"))));

  const cardEl = h("div", {
    display: "flex", width: cardW, padding: 8, borderRadius: 28, background: st.frame,
    boxShadow: st.glow ? `${st.glow}, 0 24px 50px rgba(0,0,0,0.5)` : "0 24px 50px rgba(0,0,0,0.5)",
    transform: "rotate(-3deg)",
  }, cardInner);

  const right = h("div", { display: "flex", flexDirection: "column", flex: 1, marginLeft: 70, color: "#ffffff" },
    h("div", { display: "flex", alignSelf: "flex-start", padding: "4px 16px", borderRadius: 8, background: "#ff3d5a", fontFamily: "Dela Gothic One", fontSize: 22, letterSpacing: 2 }, "ON AIR"),
    h("div", { display: "flex", marginTop: 26, fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 32, color: SIGNAL }, "ツイキャス配信者ガチャで"),
    h("div", { display: "flex", alignItems: "baseline", marginTop: 8 },
      h("div", { display: "flex", fontFamily: "Dela Gothic One", fontSize: 76, color: HEADLINE_COLOR[rarity] || "#ffffff" }, rarity),
      h("div", { display: "flex", fontFamily: "Dela Gothic One", fontSize: 44, marginLeft: 14 }, "を引いた！")),
    h("div", { display: "flex", marginTop: 18, fontFamily: "Dela Gothic One", fontSize: [...name].length > 16 ? 36 : [...name].length > 9 ? 44 : 58, lineHeight: 1.15, maxHeight: 140, overflow: "hidden" }, name),
    h("div", { display: "flex", marginTop: 14, fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 28, opacity: 0.75 },
      `サポーター ${scText}人`),
    h("div", { display: "flex", marginTop: 40, fontFamily: "Zen Kaku Gothic New", fontWeight: 700, fontSize: 22, opacity: 0.5 }, "twicas-gacha.github.io/twitcas-gacha"));

  const root = h("div", {
    width: "100%", height: "100%", display: "flex", alignItems: "center", padding: "0 70px 0 96px",
    background: "linear-gradient(160deg, #2b2668 0%, #211d4f 45%, #120f33 100%)",
  }, cardEl, right);

  // 画像に出る文字（フォントを必要な文字だけにするため）
  const text = [shortName, name, rarity, scText, initial,
    "サポーター人ツイキャス配信者ガチャでを引いた！ON AIR　twicas-gacha.github.io/…0123456789,"].join("");
  const fonts = await loadFonts(text);

  // 最後まで描き切ってから返す（途中で失敗したときに、壊れた画像ではなくエラーとして扱えるように）
  const res = new ImageResponse(root, { width: 1200, height: 630, fonts, emoji: "twemoji" });
  const png = await res.arrayBuffer();
  return new Response(png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    },
  });
}
