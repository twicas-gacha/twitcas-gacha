(() => {
  "use strict";
  const CFG = window.GACHA_CONFIG || {};
  const $ = (s, el = document) => el.querySelector(s);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  };
  const fmt = (n) => Number(n || 0).toLocaleString("ja-JP");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  // レア度。top は「サポーター数の上位何割までをこのレア度にするか」の累計
  const R = [
    { k: "LR", rate: 0.005, top: 0.01, pt: 100 },
    { k: "UR", rate: 0.015, top: 0.04, pt: 40 },
    { k: "SSR", rate: 0.06, top: 0.12, pt: 15 },
    { k: "SR", rate: 0.12, top: 0.3, pt: 5 },
    { k: "R", rate: 0.3, top: 0.6, pt: 2 },
    { k: "N", rate: 0.5, top: 1, pt: 1 },
  ];
  const SR_INDEX = 3;
  const COST10 = 50;
  const COST_NEW1 = 100; // 新顔確定（まだ図鑑にない人が必ず出る）1回
  const COST_NEW10 = 1000; // 新顔確定10連
  const UNLOCK_COST = 100;
  const DUP_BONUS = 3;
  const DAILY_BONUS = 30;

  let ALL = [];
  const BYID = new Map();
  let PACKS = [];
  let currentPack = "all";
  let isDemo = false;
  let state;
  let KEY = "tcgacha_v1";

  // ---------- 保存 ----------
  // cards: 引いたカードの控え。配信者が収録から外れても図鑑に残すために使う
  const defaults = () => ({ owned: {}, got: {}, fav: {}, cards: {}, points: 0, draws: 0, tens: 0, unlocked: [], achv: [], daily: "", skip: false });
  const snapshot = (s) => ({ id: s.id, n: s.n, sid: s.sid, img: s.img, lv: s.lv, sc: s.sc, ri: s.ri, main: s.main, mainName: s.mainName, subName: s.subName, demo: s.demo });
  function load() {
    try {
      return Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || "{}"));
    } catch {
      return defaults();
    }
  }
  // 保存できているか。できていないときは画面に警告を出し、保存済みの古い記録で上書きしない
  let saveOk = true;
  function setSaveOk(ok) {
    if (saveOk && !ok) toast("記録をこのブラウザに保存できなかった。「このサイト」でバックアップを取ってほしい");
    saveOk = ok;
    const el = $("#save-warn");
    if (el) el.hidden = ok;
  }
  function save() {
    const tryWrite = (obj) => {
      try {
        localStorage.setItem(KEY, JSON.stringify(obj));
        return true;
      } catch {
        return false;
      }
    };
    let ok = tryWrite(state);
    // 容量が足りないときは、収録中の人の控え（あとで作り直せる）を省いて保存し直す
    if (!ok) ok = tryWrite({ ...state, cards: Object.fromEntries(Object.entries(state.cards).filter(([id]) => !BYID.has(id))) });
    setSaveOk(ok);
    $("#points").textContent = fmt(state.points);
    return ok;
  }
  // 別のタブや前に開いた画面が古い記録で上書きしないよう、操作の前に保存済みの最新の記録を読み直す
  function refresh() {
    try {
      // 保存に失敗している間は、この画面の記録のほうが新しいので読み直さない
      if (saveOk && localStorage.getItem(KEY) != null) state = load();
    } catch {}
    $("#points").textContent = fmt(state.points);
  }

  // ---------- アイコン ----------
  function hash(str) {
    let x = 0;
    for (const c of String(str)) x = (x * 31 + c.codePointAt(0)) >>> 0;
    return x;
  }
  function avatar(s) {
    const hue = hash(s.id) % 360;
    const ch = [...(s.n || "?")][0];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},75%,62%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},70%,42%)"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><text x="50" y="66" font-size="46" text-anchor="middle" fill="#fff" font-family="Dela Gothic One, sans-serif">${ch.replace(/[<&>]/g, "")}</text></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
  // APIのアイコンURLは小さいサイズなので、同じ画像の大きいサイズのURLに置き換える
  function hiRes(url) {
    if (!url) return "";
    return url
      .replace(/(pbs\.twimg\.com\/profile_images\/.+)_(normal|bigger|mini)(\.\w+)$/, "$1_400x400$3")
      .replace(/(googleusercontent\.com\/.+)=s\d+(-c)?$/, "$1=s400-c")
      .replace(/^https:\/\/[^/]+\/image3s\/(img-twitcasting\.s3[^/]*\.amazonaws\.com\/.+)_64(\.\w+)$/, "https://$1_256$2");
  }
  function img(s, cls) {
    // 大きいサイズ → 元のサイズ → 自動生成アイコン の順に試す
    const tries = [hiRes(s.img), s.img].filter((u, i, a) => u && a.indexOf(u) === i);
    const el = h("img", { class: cls, alt: "", loading: "lazy", referrerpolicy: "no-referrer", src: tries.shift() || avatar(s) });
    let done = false;
    el.addEventListener("error", () => {
      if (done) return;
      const next = tries.shift();
      if (!next) done = true;
      el.src = next || avatar(s);
    });
    return el;
  }

  // ---------- 掲載停止（本人の希望で外した配信者） ----------
  // すでに引いた人のブラウザにも、名前・アイコン・紹介文などを残さない
  let EXCL = new Set();
  const exclKey = (v) => String(v || "").toLowerCase().replace(/^@/, "").replace(/^c:/, "");
  const isExcluded = (o) => !!o && (EXCL.has(exclKey(o.id)) || (!!o.sid && EXCL.has(exclKey(o.sid))));
  const maskedCard = (id, ri) => ({ id, ri: ri ?? 5, n: "掲載終了", sid: "", img: "", p: "", sc: 0, lv: 0, main: "", mainName: "", subName: "", retired: true, masked: true });
  // 保存してある記録から、掲載停止の配信者の名前などを消す（ランクだけ残して、図鑑の枚数と実績は変えない）
  function purgeExcluded(st) {
    for (const id of Object.keys(st.cards || {})) {
      const c = st.cards[id];
      if (c && !c.masked && (isExcluded(c) || isExcluded({ id }))) st.cards[id] = { id, ri: c.ri, masked: true };
    }
    for (const id of Object.keys(st.owned || {})) {
      if (!st.cards[id] && isExcluded({ id })) st.cards[id] = { id, ri: 5, masked: true };
    }
  }

  // ---------- データ準備 ----------
  async function loadData() {
    try {
      const r = await fetch("data/excluded.json", { cache: "no-cache" });
      if (r.ok) EXCL = new Set((await r.json()).map(exclKey).filter(Boolean));
    } catch {}
    let data = null;
    try {
      const res = await fetch("data/streamers.json", { cache: "no-cache" });
      if (res.ok) data = await res.json();
    } catch {}
    const minSup = Number(data?.min ?? CFG.minSupporters ?? 0);
    let list = (data?.streamers || []).filter((s) => s.upd && s.n && s.sc >= minSup && !isExcluded(s));
    if (data?.min != null) document.querySelectorAll(".min-sup").forEach((el) => { el.textContent = data.min; });
    if (data?.months != null) document.querySelectorAll(".active-months").forEach((el) => { el.textContent = data.months; });
    if (!list.length && CFG.demoWhenEmpty !== false && window.makeDemoData) {
      data = window.makeDemoData();
      list = data.streamers;
      isDemo = true;
      KEY += "_demo";
    }
    const cats = data?.categories || {};
    list.sort((a, b) => b.sc - a.sc);
    const n = list.length;
    let ri = 0;
    list.forEach((s, i) => {
      // 上位から順にレア度を割り当てる（人数が少なくても各レア度に最低1人は入るように）
      while (ri < R.length - 1 && i >= Math.max(Math.round(R[ri].top * n), ri + 1)) ri++;
      s.ri = ri;
      s.no = i + 1;
      const c = cats[s.cat];
      s.main = c?.m || "other";
      s.mainName = c?.mn || "その他";
      s.subName = c?.sn || "";
      BYID.set(s.id, s);
    });
    ALL = list;
    const groups = new Map();
    for (const s of list) {
      if (!groups.has(s.main)) groups.set(s.main, { id: s.main, name: s.mainName, members: [] });
      groups.get(s.main).members.push(s);
    }
    const genre = [...groups.values()]
      .filter((g) => g.id !== "other" && g.members.length >= 10)
      .sort((a, b) => b.members.length - a.members.length)
      .slice(0, 6);
    PACKS = [{ id: "all", name: "全ジャンル", members: list }, ...genre];
    for (const p of PACKS) {
      p.tiers = R.map(() => []);
      for (const s of p.members) p.tiers[s.ri].push(s);
    }
    return data;
  }

  // ---------- ガチャ ----------
  function rollRarity() {
    let r = Math.random();
    for (let i = 0; i < R.length; i++) {
      if (r < R[i].rate) return i;
      r -= R[i].rate;
    }
    return R.length - 1;
  }
  // skip: 出さない配信者（新顔確定では図鑑にある人と、同じ10連で出た人）
  function drawFrom(pack, minRarity, skip) {
    let ri = rollRarity();
    if (minRarity != null && ri > minRarity) ri = minRarity;
    for (let d = 0; d < R.length; d++) {
      for (const j of [ri + d, ri - d]) {
        if (j < 0 || j >= R.length) continue;
        const tier = skip ? pack.tiers[j].filter((s) => !skip(s)) : pack.tiers[j];
        if (tier.length) return pick(tier);
      }
    }
    return null;
  }
  const newLeft = (pack) => pack.members.reduce((n, s) => n + (state.owned[s.id] ? 0 : 1), 0);
  function record(s) {
    const isNew = !state.owned[s.id];
    state.owned[s.id] = (state.owned[s.id] || 0) + 1;
    if (isNew) state.got[s.id] = Date.now();
    state.cards[s.id] = snapshot(s);
    const pt = R[s.ri].pt + (isNew ? 0 : DUP_BONUS);
    state.points += pt;
    state.draws++;
    return { s, isNew, pt };
  }
  const packById = (id) => PACKS.find((p) => p.id === id) || PACKS[0];
  const isUnlocked = (id) => id === "all" || state.unlocked.includes(id);

  // ---------- 実績 ----------
  // 収録から外れた配信者のカードも数える（実績の進み具合が減らないように）
  const ownedCount = () => Object.keys(state.owned).length;
  const hasRarity = (i) => Object.keys(state.owned).some((id) => (BYID.get(id) ?? state.cards[id])?.ri <= i);
  // 図鑑に出すカード: 収録中のものは最新の情報、外れたものは引いたときの控え
  const ownedCards = () =>
    Object.keys(state.owned)
      .map((id) => {
        const c = state.cards[id];
        if (c?.masked || isExcluded({ id })) return maskedCard(id, c?.ri);
        return BYID.get(id) ?? (c && { ...c, retired: true });
      })
      .filter(Boolean);
  const ACHV = [
    { id: "d1", name: "はじめての1枚", desc: "ガチャを1回引く", pt: 10, ok: () => state.draws >= 1 },
    { id: "d10", name: "初見さん卒業", desc: "ガチャを10回引く", pt: 20, ok: () => state.draws >= 10 },
    { id: "d100", name: "常連リスナー", desc: "ガチャを100回引く", pt: 100, ok: () => state.draws >= 100 },
    { id: "d1000", name: "枠に住んでいる", desc: "ガチャを1000回引く", pt: 500, ok: () => state.draws >= 1000 },
    { id: "ten", name: "10連デビュー", desc: "10連を引く", pt: 30, ok: () => state.tens >= 1 },
    { id: "c10", name: "顔なじみ", desc: "図鑑に10人そろえる", pt: 30, ok: () => ownedCount() >= 10 },
    { id: "c100", name: "配信者に詳しい人", desc: "図鑑に100人そろえる", pt: 150, ok: () => ownedCount() >= 100 },
    { id: "c500", name: "ツイキャス博士", desc: "図鑑に500人そろえる", pt: 500, ok: () => ownedCount() >= 500 },
    { id: "ssr", name: "大物を引いた", desc: "SSR以上を引く", pt: 30, ok: () => hasRarity(2) },
    { id: "ur", name: "神引き", desc: "UR以上を引く", pt: 80, ok: () => hasRarity(1) },
    { id: "lr", name: "伝説を引いた", desc: "LRを引く", pt: 200, ok: () => hasRarity(0) },
    { id: "dup3", name: "推しが重なる", desc: "同じ配信者を3回引く", pt: 30, ok: () => Object.values(state.owned).some((c) => c >= 3) },
    { id: "fav", name: "推し登録", desc: "お気に入りを1人登録する", pt: 10, ok: () => Object.keys(state.fav).length >= 1 },
    { id: "unlock", name: "ジャンル開拓", desc: "ジャンル別パックを1つ解放する", pt: 20, ok: () => state.unlocked.length >= 1 },
    { id: "unlockall", name: "全ジャンル制覇", desc: "ジャンル別パックをすべて解放する", pt: 100, ok: () => PACKS.length > 1 && PACKS.slice(1).every((p) => state.unlocked.includes(p.id)) },
  ];
  function checkAchv() {
    for (const a of ACHV) {
      if (!state.achv.includes(a.id) && a.ok()) {
        state.achv.push(a.id);
        state.points += a.pt;
        toast(`実績「${a.name}」達成　+${a.pt}pt`);
      }
    }
    save();
  }

  // ---------- トースト ----------
  const toastQueue = [];
  let toasting = false;
  function toast(msg) {
    toastQueue.push(msg);
    if (toasting) return;
    toasting = true;
    (async () => {
      const el = $("#toast");
      while (toastQueue.length) {
        el.textContent = toastQueue.shift();
        el.classList.add("show");
        await sleep(2200);
        el.classList.remove("show");
        await sleep(250);
      }
      toasting = false;
    })();
  }

  // ---------- カード ----------
  function card(s, { isNew = false, big = true } = {}) {
    const r = R[s.ri].k;
    if (s.masked) {
      return h("article", { class: `card r-${r} masked${big ? "" : " mini"}` },
        h("div", { class: "c-head" }, h("span", { class: "c-name" }, "掲載終了"), h("span", { class: "c-rar" }, r)),
        h("div", { class: "c-img c-masked" }, h("span", {}, "掲載終了")),
        big ? h("p", { class: "c-bio" }, "この配信者は、本人の希望でガチャへの掲載を終了した。") : null
      );
    }
    const genre = s.subName && s.subName !== s.mainName ? `${s.mainName}・${s.subName}` : s.mainName;
    return h("article", { class: `card r-${r}${big ? "" : " mini"}` },
      h("div", { class: "c-head" }, h("span", { class: "c-name" }, s.n), h("span", { class: "c-rar" }, r)),
      h("div", { class: "c-img" }, img(s), isNew ? h("span", { class: "c-new" }, "NEW") : null,
        s.retired ? h("span", { class: "c-retired" }, "掲載終了") : null),
      big ? h("div", { class: "c-meta" }, h("span", {}, genre), h("span", {}, "@" + s.sid)) : null,
      big ? h("p", { class: "c-bio" }, s.p || "自己紹介はまだない") : null,
      big
        ? h("div", { class: "c-stat" }, h("span", {}, "サポーター"), h("b", {}, fmt(s.sc)), h("span", {}, "人"))
        : h("div", { class: "c-mini-stat" }, fmt(s.sc) + "人"),
      big ? h("div", { class: "c-foot" }, h("span", {}, "Lv." + (s.lv ?? 0)), h("span", {}, s.retired ? "掲載終了" : `No.${fmt(s.no)} / ${fmt(ALL.length)}`)) : null
    );
  }
  function cardActions(s) {
    const favBtn = h("button", { class: "icon-btn" + (state.fav[s.id] ? " on" : ""), "aria-pressed": String(!!state.fav[s.id]), "aria-label": "お気に入り" }, "♥");
    favBtn.addEventListener("click", () => {
      refresh();
      if (state.fav[s.id]) delete state.fav[s.id];
      else state.fav[s.id] = 1;
      favBtn.classList.toggle("on", !!state.fav[s.id]);
      favBtn.setAttribute("aria-pressed", String(!!state.fav[s.id]));
      checkAchv();
    });
    const shareText = `ツイキャス配信者ガチャで【${R[s.ri].k}】${s.n}さんを引いた！ #配信者ガチャ`;
    // X は同じURLの「画像なし」の情報をしばらく覚えているため、共有用には印を付けた別のURLを使う。
    // 共有用の画像（ogp.jpg）を作り直したときは、この数字を上げると新しい画像で表示される
    const SHARE_VERSION = 1;
    // 共有用サービス（Vercel）があれば、引いたカードの画像が出る共有用ページを使う
    const shareBase = (CFG.shareBase || "").replace(/\/+$/, "");
    const pageUrl = shareBase && !s.demo
      ? `${shareBase}/c/${encodeURIComponent(s.id)}?r=${R[s.ri].k}`
      : `${location.origin}${location.pathname}?share=${SHARE_VERSION}`;
    const shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(pageUrl)}`;
    return h("div", { class: "card-actions" },
      s.demo
        ? h("span", { class: "btn ghost disabled", title: "デモの配信者は架空です" }, "配信ページを見る")
        : h("a", { class: "btn ghost", href: `https://twitcasting.tv/${encodeURIComponent(s.sid)}`, target: "_blank", rel: "noopener" }, "配信ページを見る"),
      favBtn,
      h("a", { class: "icon-btn", href: shareUrl, target: "_blank", rel: "noopener", "aria-label": "Xでシェア" }, "𝕏")
    );
  }

  // ---------- 演出オーバーレイ ----------
  const ov = $("#overlay");
  const ovStage = $("#ov-stage");
  const ovActions = $("#ov-actions");
  let skipRequested = false;
  ovStage.addEventListener("click", () => { skipRequested = true; });
  const wait = async (ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (skipRequested) return;
      await sleep(30);
    }
  };
  function openOverlay() {
    ov.hidden = false;
    document.body.classList.add("locked");
    ovStage.replaceChildren();
    ovActions.replaceChildren();
    skipRequested = false;
    ov.scrollTop = 0; // 結果は上から見せる
  }
  function closeOverlay() {
    ov.hidden = true;
    document.body.classList.remove("locked");
    ovStage.replaceChildren();
    ovActions.replaceChildren();
    renderGacha();
    $("#draw1").focus();
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if ($(".detail")) $(".detail").remove();
      else if (!ov.hidden && ovActions.childElementCount) closeOverlay();
    }
  });

  function packEl(pack, glow) {
    return h("div", { class: "pack big" + (glow ? " glow-" + glow : "") },
      h("span", { class: "pack-crimp" }),
      h("span", { class: "pack-onair" }, "ON AIR"),
      h("span", { class: "pack-title" }, pack.name),
      h("span", { class: "pack-sub" }, "配信者カード"),
      h("span", { class: "pack-crimp bottom" })
    );
  }
  const glowFor = (ri) => (ri <= 0 ? "LR" : ri <= 1 ? "UR" : ri <= 2 ? "SSR" : null);

  async function playOpening(pack, bestRi) {
    const p = packEl(pack, glowFor(bestRi));
    ovStage.append(p);
    await wait(250);
    p.classList.add("shake");
    await wait(1000);
    p.classList.add("tear");
    await wait(450);
    const flash = h("div", { class: "flash" + (glowFor(bestRi) ? " f-" + glowFor(bestRi) : "") });
    ovStage.append(flash);
    await wait(350);
    p.remove();
  }

  async function drawSingle(fresh = false) {
    refresh();
    const pack = packById(currentPack);
    if (!pack.members.length) return;
    if (fresh) {
      if (state.points < COST_NEW1) return toast(`新顔確定には${COST_NEW1}ptが必要（いま${state.points}pt）`);
      if (!newLeft(pack)) return toast(`${pack.name}パックの配信者はもう全員図鑑にいる`);
      state.points -= COST_NEW1;
    }
    const res = record(drawFrom(pack, null, fresh ? (s) => state.owned[s.id] : null));
    save();
    openOverlay();
    if (!state.skip) await playOpening(pack, res.s.ri);
    ovStage.replaceChildren();
    const wrap = h("div", { class: "reveal" + (state.skip || skipRequested ? " instant" : "") },
      h("div", { class: "flipper" },
        h("div", { class: "back r-" + R[res.s.ri].k }, h("span", {}, "配信者ガチャ")),
        h("div", { class: "front" }, card(res.s, { isNew: res.isNew }))
      )
    );
    ovStage.append(wrap);
    requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add("go")));
    ovStage.append(h("p", { class: "earned" }, `+${res.pt}pt` + (res.isNew ? "　図鑑に追加" : `　${state.owned[res.s.id]}回目`)));
    ovStage.append(cardActions(res.s));
    ovActions.append(
      h("button", { class: "btn primary", onclick: () => drawSingle(fresh) }, fresh ? `もう1回新顔確定（${COST_NEW1}pt）` : "もう1回"),
      h("button", { class: "btn", onclick: closeOverlay }, "閉じる")
    );
    ovActions.firstChild.focus({ preventScroll: true });
    checkAchv();
  }

  async function drawTen(fresh = false) {
    refresh();
    const pack = packById(currentPack);
    const cost = fresh ? COST_NEW10 : COST10;
    if (state.points < cost) {
      toast(`${fresh ? "新顔確定10連" : "10連"}には${cost}ptが必要（いま${state.points}pt）。1回引くとポイントがたまる`);
      return;
    }
    if (fresh && newLeft(pack) < 10) return toast(`${pack.name}パックで図鑑にいない配信者が10人未満なので、新顔確定10連は引けない`);
    state.points -= cost;
    state.tens++;
    const results = [];
    // 新顔確定: この10連で出す前の図鑑を基準に、図鑑にいる人と同じ10連で出た人を外す
    const before = new Set(Object.keys(state.owned));
    const picked = new Set();
    const skip = fresh ? (s) => before.has(s.id) || picked.has(s.id) : null;
    for (let i = 0; i < 10; i++) {
      // 10連は最後の1枚でSR以上を保証する
      const needSR = i === 9 && results.every((r) => r.s.ri > SR_INDEX);
      const s = drawFrom(pack, needSR ? SR_INDEX : null, skip);
      picked.add(s.id);
      results.push(record(s));
    }
    save();
    openOverlay();
    const best = Math.min(...results.map((r) => r.s.ri));
    if (!state.skip) await playOpening(pack, best);
    ovStage.replaceChildren();
    const grid = h("div", { class: "ten" });
    const slots = results.map((res) => {
      const slot = h("button", { class: "slot", "aria-label": `${R[res.s.ri].k} ${res.s.n}` },
        h("div", { class: "flipper" },
          h("div", { class: "back r-" + R[res.s.ri].k }, h("span", {}, "配信者ガチャ")),
          h("div", { class: "front" }, card(res.s, { isNew: res.isNew, big: false }))
        )
      );
      slot.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!slot.classList.contains("go")) slot.classList.add("go");
        else showDetail(res.s, res.isNew);
      });
      grid.append(slot);
      return slot;
    });
    ovStage.append(grid);
    const total = results.reduce((a, r) => a + r.pt, 0);
    const newCount = results.filter((r) => r.isNew).length;
    for (const slot of slots) {
      if (state.skip || skipRequested) break;
      await wait(260);
      slot.classList.add("go");
    }
    slots.forEach((s) => s.classList.add("go"));
    ovStage.append(h("p", { class: "earned" }, `+${total}pt　新しく図鑑に入った配信者 ${newCount}人　カードを押すと詳しく見られる`));
    ovActions.append(
      h("button", { class: "btn primary", onclick: () => drawTen(fresh) }, fresh ? `もう新顔確定10連（${fmt(COST_NEW10)}pt）` : `もう10連（${COST10}pt）`),
      h("button", { class: "btn", onclick: closeOverlay }, "閉じる")
    );
    ovActions.lastChild.focus({ preventScroll: true });
    checkAchv();
  }

  function showDetail(s, isNew) {
    const box = h("div", { class: "detail", role: "dialog", "aria-modal": "true", "aria-label": s.n });
    box.addEventListener("click", (e) => { if (e.target === box) box.remove(); });
    box.append(
      h("div", { class: "detail-inner" },
        card(s, { isNew }),
        h("p", { class: "earned" }, `引いた回数 ${state.owned[s.id] || 0}回`),
        s.masked ? null : cardActions(s),
        h("button", { class: "btn", onclick: () => box.remove() }, "閉じる")
      )
    );
    document.body.append(box);
    box.querySelector(".btn:last-child").focus();
  }

  // ---------- ガチャ画面 ----------
  function renderGacha() {
    const pack = packById(currentPack);
    const list = $("#pack-list");
    list.replaceChildren(
      ...PACKS.map((p) => {
        const locked = !isUnlocked(p.id);
        return h("button", { class: "chip" + (p.id === currentPack ? " on" : ""), role: "tab", "aria-selected": String(p.id === currentPack), onclick: () => { currentPack = p.id; renderGacha(); } },
          h("span", {}, p.name),
          h("small", {}, locked ? `🔒${UNLOCK_COST}pt` : `${fmt(p.members.length)}人`)
        );
      })
    );
    $("#pack-title").textContent = pack.name;
    $("#pack-name").textContent = pack.name;
    $("#pack-own").textContent = fmt(pack.members.filter((s) => state.owned[s.id]).length);
    $("#pack-total").textContent = fmt(pack.members.length);
    $("#rates").textContent = "排出率　" + R.map((r) => `${r.k} ${(r.rate * 100).toFixed(1)}%`).join("　");
    const locked = !isUnlocked(pack.id);
    const d1 = $("#draw1");
    const d10 = $("#draw10");
    $("#draw10-cost").textContent = `${COST10}pt`; // ボタンの表示を設定値にそろえる
    const n1 = $("#draw-new1");
    const n10 = $("#draw-new10");
    const left = newLeft(pack);
    $("#new1-cost").textContent = `${COST_NEW1}pt`;
    $("#new10-cost").textContent = `${fmt(COST_NEW10)}pt`;
    $("#fresh").hidden = locked;
    n1.disabled = state.points < COST_NEW1 || left < 1;
    n10.disabled = state.points < COST_NEW10 || left < 10;
    if (locked) {
      d1.textContent = `${UNLOCK_COST}ptで解放する`;
      d10.hidden = true;
      $("#hint").textContent = state.points >= UNLOCK_COST ? "解放すると、このジャンルの配信者だけが出るパックをずっと引ける" : `あと${UNLOCK_COST - state.points}ptで解放できる。全ジャンルで引いてポイントをためよう`;
    } else {
      d1.textContent = "1回引く";
      d10.hidden = false;
      d10.disabled = state.points < COST10;
      $("#hint").textContent = state.points < COST10 ? `10連まであと${COST10 - state.points}pt。1回引くたびにレア度に応じてポイントがもらえる` : "";
    }
    // 背景の伏せカード
    const wall = $("#wall");
    if (!wall.childElementCount || wall.dataset.pack !== pack.id) {
      wall.dataset.pack = pack.id;
      const pool = pack.members.length ? pack.members : ALL;
      wall.replaceChildren(...Array.from({ length: 18 }, () => h("div", { class: "w-card" }, img(pick(pool)))));
    }
  }

  function onDraw1() {
    refresh();
    const pack = packById(currentPack);
    if (!isUnlocked(pack.id)) {
      if (state.points < UNLOCK_COST) return toast(`解放には${UNLOCK_COST}ptが必要（いま${state.points}pt）`);
      state.points -= UNLOCK_COST;
      state.unlocked.push(pack.id);
      toast(`${pack.name}パックを解放した`);
      checkAchv();
      renderGacha();
      return;
    }
    drawSingle();
  }

  // ---------- 図鑑 ----------
  function renderZukan() {
    const owned = ALL.filter((s) => state.owned[s.id]);
    const cards = ownedCards();
    const retiredCount = cards.filter((s) => s.retired).length;
    $("#zukan-summary").replaceChildren(
      h("p", { class: "z-total" }, h("b", {}, fmt(owned.length)), ` / ${fmt(ALL.length)}人`,
        retiredCount ? h("small", { class: "z-retired" }, `ほかに掲載終了のカード ${fmt(retiredCount)}枚`) : null),
      h("div", { class: "z-bars" },
        R.map((r, i) => {
          const total = ALL.filter((s) => s.ri === i).length;
          const have = owned.filter((s) => s.ri === i).length;
          return h("div", { class: `z-bar r-${r.k}` },
            h("span", { class: "z-k" }, r.k),
            h("span", { class: "z-track" }, h("span", { class: "z-fill", style: `width:${total ? (have / total) * 100 : 0}%` })),
            h("span", { class: "z-n" }, `${fmt(have)} / ${fmt(total)}`)
          );
        })
      )
    );
    const fr = $("#f-rarity").value;
    const fc = $("#f-cat").value;
    const sort = $("#f-sort").value;
    const favOnly = $("#f-fav").checked;
    // 名前・IDで探す（全角・半角、大文字・小文字、ひらがな・カタカナの違い、先頭の @ は気にしない）
    const norm = (v) =>
      String(v || "").normalize("NFKC").toLowerCase().replace(/\s+/g, "")
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    const q = norm($("#f-q").value).replace(/^@/, "");
    let list = cards.filter((s) =>
      (fr === "" || s.ri === Number(fr)) && (fc === "" || s.main === fc) && (!favOnly || state.fav[s.id]) &&
      (!q || norm(s.n).includes(q) || norm(s.sid).includes(q)));
    if (sort === "new") list.sort((a, b) => (state.got[b.id] || 0) - (state.got[a.id] || 0));
    else if (sort === "rank") list.sort((a, b) => b.sc - a.sc);
    else list.sort((a, b) => state.owned[b.id] - state.owned[a.id]);
    const grid = $("#zukan-grid");
    const shown = list.slice(0, 300);
    grid.replaceChildren(
      ...shown.map((s) => {
        const b = h("button", { class: "slot go", "aria-label": `${R[s.ri].k} ${s.n}`, onclick: () => showDetail(s) },
          card(s, { big: false }),
          state.owned[s.id] > 1 ? h("span", { class: "count" }, "×" + state.owned[s.id]) : null
        );
        return b;
      }),
      list.length > shown.length ? h("p", { class: "more" }, `ほか${fmt(list.length - shown.length)}人。絞り込むと表示できる`) : ""
    );
    $("#zukan-empty").hidden = cards.length > 0;
    $("#zukan-empty").textContent = cards.length ? "" : "まだカードがない。ガチャを引くとここに並ぶ。";
    if (cards.length && !list.length) {
      grid.append(h("p", { class: "more" }, q ? `「${$("#f-q").value.trim()}」に当てはまるカードは、まだ持っていない` : "この条件のカードはまだない"));
    } else if (q) {
      grid.prepend(h("p", { class: "more" }, `「${$("#f-q").value.trim()}」で ${fmt(list.length)}枚見つかった`));
    }
  }
  function setupFilters() {
    const fr = $("#f-rarity");
    R.forEach((r, i) => fr.append(h("option", { value: i }, r.k)));
    const fc = $("#f-cat");
    PACKS.slice(1).forEach((p) => fc.append(h("option", { value: p.id }, p.name)));
    for (const id of ["#f-rarity", "#f-cat", "#f-sort", "#f-fav"]) $(id).addEventListener("change", renderZukan);
    // 検索は打つたびに絞り込む（打ち終わるのを少し待ってから）
    let qTimer = 0;
    $("#f-q").addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(renderZukan, 150);
    });
  }

  // ---------- 実績 ----------
  function renderAchv() {
    $("#achv-list").replaceChildren(
      ...ACHV.map((a) => {
        const done = state.achv.includes(a.id);
        return h("li", { class: done ? "done" : "" },
          h("span", { class: "a-mark", "aria-hidden": "true" }, done ? "★" : "☆"),
          h("span", { class: "a-body" }, h("b", {}, a.name), h("span", {}, a.desc)),
          h("span", { class: "a-pt" }, (done ? "獲得 " : "") + `${a.pt}pt`)
        );
      })
    );
  }

  // ---------- このサイト ----------
  function optoutUrl() {
    if (CFG.optoutUrl) return CFG.optoutUrl;
    let repo = CFG.repo;
    if (!repo && location.hostname.endsWith(".github.io")) {
      const owner = location.hostname.split(".")[0];
      const name = location.pathname.split("/").filter(Boolean)[0] || `${owner}.github.io`;
      repo = `${owner}/${name}`;
    }
    return repo ? `https://github.com/${repo}/issues/new?template=optout.yml` : "";
  }
  function renderAbout(data) {
    const link = $("#optout-link");
    const url = optoutUrl();
    if (url) link.href = url;
    else link.replaceWith(h("span", {}, "申請先はまだ準備中です。"));
    $("#data-updated").textContent = isDemo
      ? "いまはデータ収集前のため、架空の配信者でデモ表示しています。"
      : `収録 ${fmt(ALL.length)}人　データ更新 ${data?.updated ? new Date(data.updated).toLocaleString("ja-JP") : "不明"}`;
    // レア度の決め方の表（順位の範囲と確率は設定 R から、人数とサポーター数はいまの収録データから）
    const pct = (v) => `${Math.round(v * 1000) / 10}`.replace(/\.0$/, "");
    $("#rarity-rows").replaceChildren(
      ...R.map((r, i) => {
        const from = i === 0 ? 0 : R[i - 1].top;
        const range = i === 0 ? `上位${pct(r.top)}％` : i === R.length - 1 ? `残りの${pct(1 - from)}％` : `上位${pct(from)}〜${pct(r.top)}％`;
        const members = ALL.filter((s) => s.ri === i);
        const scs = members.map((s) => s.sc);
        const scText = scs.length ? `${fmt(Math.min(...scs))}〜${fmt(Math.max(...scs))}人` : "-";
        return h("tr", {},
          h("td", {}, h("span", { class: `rar-tag r-${r.k}` }, r.k)),
          h("td", {}, range),
          h("td", {}, `${pct(r.rate)}％`),
          h("td", { class: "num" }, `${fmt(members.length)}人`, h("small", { class: "sc-range" }, scText)));
      })
    );
    const reset = $("#reset");
    let armed = false;
    reset.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        reset.textContent = "もう一度押すと消える";
        setTimeout(() => { armed = false; reset.textContent = "記録をすべて消す"; }, 4000);
        return;
      }
      state = defaults();
      save();
      armed = false;
      reset.textContent = "記録をすべて消す";
      toast("記録を消した");
    });
  }

  // ---------- サイト制作者 ----------
  function renderMaker() {
    const m = CFG.maker;
    const box = $("#maker");
    if (!m) return;
    // 収録データに本人がいれば、そのアイコン（最新）を使う
    const me = ALL.find((s) => s.sid && m.twitcastingId && s.sid.toLowerCase() === m.twitcastingId.toLowerCase());
    const icon = img({ id: "maker", n: m.name, img: me?.img || m.icon }, "maker-icon");
    icon.alt = m.name;
    icon.loading = "eager";
    const links = [];
    if (m.x) links.push(h("a", { class: "btn maker-link", href: m.x, target: "_blank", rel: "noopener" }, h("span", { class: "maker-mark", "aria-hidden": "true" }, "𝕏"), "X（旧Twitter）"));
    if (m.twitcastingId) {
      links.push(h("a", { class: "btn maker-link", href: `https://twitcasting.tv/${encodeURIComponent(m.twitcastingId)}`, target: "_blank", rel: "noopener" },
        h("span", { class: "maker-mark live", "aria-hidden": "true" }, "●"), "ツイキャス"));
    }
    box.replaceChildren(
      h("div", { class: "maker-card" },
        h("div", { class: "maker-icon-wrap" }, icon),
        h("p", { class: "maker-name" }, m.name),
        m.description ? h("p", { class: "maker-desc" }, m.description) : null,
        m.twitcastingId ? h("p", { class: "maker-id" }, "@" + m.twitcastingId) : null,
        h("div", { class: "maker-links" }, links)
      )
    );
  }

  // ---------- 画面切り替え ----------
  function route() {
    const tab = (location.hash || "#gacha").slice(1);
    const views = ["gacha", "zukan", "achv", "about", "maker"];
    const cur = views.includes(tab) ? tab : "gacha";
    for (const v of views) $("#view-" + v).hidden = v !== cur;
    document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("on", a.dataset.tab === cur));
    if (cur === "gacha") renderGacha();
    if (cur === "zukan") renderZukan();
    if (cur === "achv") renderAchv();
    if (cur === "maker") renderMaker();
    window.scrollTo(0, 0);
  }
  // スクロール位置を変えずに今のタブだけ描き直す
  function rerender() {
    const tab = (location.hash || "#gacha").slice(1);
    if (tab === "zukan") renderZukan();
    else if (tab === "achv") renderAchv();
    else if (tab === "about" || tab === "maker") return;
    else renderGacha();
  }

  // ---------- バックアップ ----------
  function backupText() {
    return JSON.stringify({ app: "tcgacha", v: 1, at: new Date().toISOString(), state });
  }
  function parseBackup(text) {
    const o = JSON.parse(String(text).trim());
    const st = o && o.app === "tcgacha" ? o.state : null;
    if (!st || typeof st !== "object" || typeof st.owned !== "object" || st.owned === null) throw new Error("bad");
    return Object.assign(defaults(), st);
  }
  function setupBackup() {
    const info = $("#backup-info");
    const msg = $("#backup-msg");
    const say = (t, bad = false) => { msg.textContent = t; msg.classList.toggle("bad", bad); };
    const refreshInfo = () => {
      let bytes = 0;
      try { bytes = (localStorage.getItem(KEY) || "").length; } catch {}
      info.textContent = `いまの記録：図鑑${fmt(Object.keys(state.owned).length)}人・${fmt(state.draws)}回引いた・${fmt(state.points)}pt（保存容量 ${(bytes / 1024).toFixed(0)}KB）${saveOk ? "" : "　※保存できていない"}`;
    };
    refreshInfo();
    window.addEventListener("hashchange", () => { if (location.hash === "#about") { refresh(); refreshInfo(); } });
    $("#backup-save").addEventListener("click", () => {
      refresh();
      const blob = new Blob([backupText()], { type: "application/json" });
      const a = h("a", { href: URL.createObjectURL(blob), download: `gacha-backup-${new Date().toLocaleDateString("sv-SE")}.json` });
      document.body.append(a);
      a.click();
      a.remove();
      say("バックアップのファイルを保存した。ダウンロードフォルダを確認してほしい");
    });
    $("#backup-copy").addEventListener("click", async () => {
      refresh();
      try {
        await navigator.clipboard.writeText(backupText());
        say("バックアップをコピーした。メモ帳アプリなどに貼り付けて残しておく");
      } catch {
        $("#backup-text").value = backupText();
        $("#backup-text").select();
        say("コピーできなかった。下の欄の文章を全部コピーして保存してほしい", true);
      }
    });
    const restore = (text) => {
      let next;
      try { next = parseBackup(text); } catch { return say("バックアップとして読み込めなかった。保存したときの内容をそのまま貼り付けてほしい", true); }
      if (!confirm(`この記録に置き換える？\n図鑑${Object.keys(next.owned).length}人・${next.draws}回引いた・${next.points}pt\n（いまの記録は上書きされる）`)) return;
      state = next;
      for (const id of Object.keys(state.owned)) if (BYID.has(id)) state.cards[id] = snapshot(BYID.get(id));
      purgeExcluded(state);
      if (!save()) return say("復元した記録を保存できなかった。ブラウザの容量が足りないかもしれない", true);
      refreshInfo();
      rerender();
      say("記録を復元した");
    };
    $("#backup-restore").addEventListener("click", () => restore($("#backup-text").value));
    $("#backup-file").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (f) restore(await f.text());
      e.target.value = "";
    });
  }

  async function init() {
    const data = await loadData();
    state = load();
    // 前から持っているカードの控えを、いまの収録データで作り直す（外れた人の控えはそのまま残す）
    for (const id of Object.keys(state.owned)) if (BYID.has(id)) state.cards[id] = snapshot(BYID.get(id));
    purgeExcluded(state);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches && !localStorage.getItem(KEY)) state.skip = true;
    $("#demo-banner").hidden = !isDemo;
    const today = new Date().toLocaleDateString("ja-JP");
    if (state.daily !== today) {
      const first = !state.daily;
      state.daily = today;
      if (!first) {
        state.points += DAILY_BONUS;
        setTimeout(() => toast(`今日のログインボーナス　+${DAILY_BONUS}pt`), 600);
      }
    }
    save();
    $("#save-warn").addEventListener("click", () => { location.hash = "#about"; $("#backup-box")?.scrollIntoView(); });
    setupBackup();
    $("#fx-skip").checked = state.skip;
    $("#fx-skip").addEventListener("change", (e) => { refresh(); state.skip = e.target.checked; save(); });
    $("#draw1").addEventListener("click", onDraw1);
    $("#draw10").addEventListener("click", () => drawTen());
    $("#draw-new1").addEventListener("click", () => drawSingle(true));
    $("#draw-new10").addEventListener("click", () => drawTen(true));
    $("#pack").addEventListener("click", onDraw1);
    setupFilters();
    renderAbout(data);
    window.addEventListener("hashchange", route);
    // 別のタブで記録が変わったとき・この画面に戻ってきたときは最新の記録で表示し直す
    const resync = () => {
      refresh();
      if (!document.body.classList.contains("locked")) rerender();
    };
    window.addEventListener("storage", (e) => { if (e.key === KEY) resync(); });
    window.addEventListener("pageshow", (e) => { if (e.persisted) resync(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") resync(); });
    route();
    if (!ALL.length) {
      $("#draw1").disabled = true;
      $("#hint").textContent = "配信者データを集めているところ。しばらくしてから開き直してほしい";
    }
  }
  init();
})();
