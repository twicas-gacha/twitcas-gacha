// 収集データがまだ無いときに使う、架空の配信者データ（実在の人物ではない）
window.makeDemoData = function () {
  let seed = 20261130;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const heads = ["ねむ", "ゆず", "もち", "こはる", "しろ", "あお", "くま", "みかん", "ぽん", "るな", "そら", "たま", "ひより", "ゆき", "こん", "ぴよ", "まめ", "さく", "りこ", "なぎ", "かぼす", "とろ", "ちゃい", "めろ"];
  const tails = ["", "ぽん", "まる", "ちゃん", "だよ", "", "ろ", "すけ", "の", "たん", "", "っち"];
  const deco = ["", "", "", "🌙", "☁️", "🍊", "🎧", "🐾", "✨", "🎮", "🌸", "☕"];
  const cats = {
    game_fps: { m: "game", mn: "ゲーム", sn: "FPS" },
    game_rpg: { m: "game", mn: "ゲーム", sn: "RPG" },
    talk_m: { m: "talk", mn: "雑談", sn: "雑談(男子)" },
    talk_f: { m: "talk", mn: "雑談", sn: "雑談(女子)" },
    music_sing: { m: "music", mn: "音楽", sn: "歌ってみた" },
    music_play: { m: "music", mn: "音楽", sn: "弾いてみた" },
    voice_asmr: { m: "voice", mn: "声", sn: "ASMR" },
    voice_radio: { m: "voice", mn: "声", sn: "ラジオ" },
    study: { m: "life", mn: "作業・勉強", sn: "作業・勉強" },
  };
  const catIds = Object.keys(cats);
  const bios = [
    "毎晩23時から雑談してます。初見さん大歓迎", "FPSをゆるくやってる社会人", "弾き語りとたまにカラオケ",
    "寝落ち枠やってます。おやすみ前にどうぞ", "作業枠で一緒にがんばろう", "ゲームと猫とコーヒー",
    "声劇・朗読が好き", "学生です。テスト期間は低浮上", "コメント全部読みます", "深夜ラジオ風に話してる",
  ];
  const streamers = [];
  for (let i = 0; i < 640; i++) {
    const name = pick(heads) + pick(tails) + pick(deco);
    // サポーター数は少数の大物と多数の小規模配信者に分かれるようにする
    const sc = Math.floor(Math.pow(rnd(), 6) * 180000) + Math.floor(rnd() * 40);
    streamers.push({
      id: "demo" + i,
      sid: "demo_" + (1000 + i),
      n: name,
      img: "",
      p: pick(bios),
      lv: Math.min(50, Math.floor(Math.log2(sc + 2) * 3 + rnd() * 5)),
      sc,
      cat: pick(catIds),
      upd: "2026-11-30T00:00:00Z",
      demo: true,
    });
  }
  streamers.sort((a, b) => b.sc - a.sc);
  return { updated: null, categories: cats, streamers, demo: true };
};
