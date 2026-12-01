// 共有用ページ: /c/<配信者ID>?r=<レア度>
// X などの読み取りロボットには、引いたカードの画像を指定したページを返す。
// 人が開いたときは、ガチャ本体へ移動させる。
import { SITE, findStreamer, cleanRarity, escapeHtml, fmt } from "../lib/core.js";

const BOT = /bot|crawler|spider|facebookexternalhit|embed|preview|slack|discord|line|whatsapp|telegram|skype|vkshare|pinterest|mastodon|misskey|bluesky|cardyb/i;

export async function GET(request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const ua = request.headers.get("user-agent") || "";
  const back = SITE + "?from=share";

  if (!BOT.test(ua)) return Response.redirect(back, 302);

  let card = null;
  try {
    ({ card } = await findStreamer(id));
  } catch (e) {
    console.error(e);
  }
  const rarity = cleanRarity(url.searchParams.get("r")) || card?.rarity || null;
  const host = `${url.protocol}//${request.headers.get("x-forwarded-host") || url.host}`;

  const title = card ? `【${rarity}】${card.name}さんを引いた！｜ツイキャス配信者ガチャ` : "ツイキャス配信者ガチャ";
  const desc = card
    ? `ツイキャス配信者ガチャで【${rarity}】${card.name}さん（サポーター${fmt(card.sc)}人）を引いた！ 引くと実在の配信者がカードで出てくる。`
    : "パックを開けると実在のツイキャス配信者がカードで出てくる。何回引いても無料。";
  const image = card
    ? `${host}/i/${encodeURIComponent(card.id)}.png?r=${rarity}&v=${card.sc}`
    : SITE + "ogp.jpg";

  const html = `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ツイキャス配信者ガチャ">
<meta property="og:locale" content="ja_JP">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(desc)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(desc)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
<meta http-equiv="refresh" content="0;url=${escapeHtml(back)}">
</head><body><a href="${escapeHtml(back)}">ツイキャス配信者ガチャを開く</a>
<script>location.replace(${JSON.stringify(back)})</script></body></html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
