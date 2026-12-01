// カードの共有用画像: /i/<配信者ID>.png?r=<レア度>
import { SITE, findStreamer, cleanRarity } from "../lib/core.js";
import { renderCardImage } from "../lib/card-image.js";

export async function GET(request) {
  const url = new URL(request.url);
  const file = url.searchParams.get("file") || "";
  const id = file.replace(/\.png$/i, "");
  try {
    const { card } = await findStreamer(id);
    if (!card) return Response.redirect(SITE + "ogp.jpg", 302); // 収録から外れた人などは共通の画像
    const rarity = cleanRarity(url.searchParams.get("r")) || card.rarity;
    return await renderCardImage(card, rarity);
  } catch (e) {
    console.error(e);
    return Response.redirect(SITE + "ogp.jpg", 302);
  }
}
