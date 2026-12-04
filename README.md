# ツイキャス配信者ガチャ

パックを開けると実在のツイキャス配信者がカードで出てくるガチャサイト。サポーター数が多いほどレア。

- 1時間ごとに GitHub Actions がツイキャスAPIで配信者を集め、`site/data/streamers.json` に貯める
  - 探し方: 配信中の枠の検索と、収録済みの配信者がサポートしている人をたどる方法の2つ
  - 収録条件: サポーター50人以上で、直近1か月以内に1回以上配信した人（`MIN_SUPPORTERS`・`ACTIVE_MONTHS` で変更可）
  - 配信時期の判定: 配信IDは時間とともに増えるので、1か月前の配信IDを1日1回だけ二分探索で求め（`data/meta.json`）、各配信者の最後の配信IDと比べる
  - 条件を満たさなくなった人はガチャから外れる。すでに引いた人の図鑑には「掲載終了」として残り、実績・ポイントは変わらない
  - 条件外だった人は公開データに残さず、IDのハッシュだけを `data/checked.json` に記録して再調査を避ける
- サイトは GitHub Pages で公開（サーバー不要・無料）
- データが空のうちは、架空の配信者でデモ表示される

## 公開までの手順

### 1. ツイキャスAPIのアプリを登録する
1. ツイキャスにログインした状態で https://twitcasting.tv/developer.php を開く
2. アプリ名・説明などを入力して登録する（Callback URL はこのサイトでは使わないので、公開予定のURLを入れておけばよい）
3. 表示された **ClientID** と **ClientSecret** を控える。ClientSecret は人に見せない

### 2. GitHub にリポジトリを作ってアップロードする
このフォルダの中身をそのまま新しいリポジトリ（例: `twitcas-gacha`）に push する。

### 3. APIキーを GitHub に登録する
リポジトリの Settings → Secrets and variables → Actions → New repository secret で2つ登録する。

| 名前 | 値 |
|---|---|
| `TWITCAS_CLIENT_ID` | 控えた ClientID |
| `TWITCAS_CLIENT_SECRET` | 控えた ClientSecret |

### 4. GitHub Pages を有効にする
Settings → Pages → Build and deployment の Source を **GitHub Actions** にする。

### 5. 最初の収集を動かす
Actions タブ →「配信者を収集して公開」→ Run workflow。数分で `https://ユーザー名.github.io/twitcas-gacha/` に公開される。
以降は1時間ごとに自動で収集・更新される。

1回の実行で使うリクエストは最大500回（約10分）。収録人数は実行のたびに増えていく。サポーター数は7日ごとに更新する。

## 掲載停止の申請への対応
サイトの「このサイト」→「掲載停止を申請する」から、GitHub の Issue として申請が届く。

**自動で反映される。** Issue が作られると `.github/workflows/optout.yml` が動き、書かれたツイキャスIDを
`site/data/excluded.json` に追加してコミットし、そのまま収集と公開を起動する（`scripts/optout.mjs`）。
IDの形（英数字・`_`・先頭の `c:`）が正しくないときは何も追加しない。Issue は自動では返信・クローズしないので、
対応したらさくが手でクローズする。手で追加したいときは、次のようにIDを足してコミットする
（収録データのIDが `c:` 付きの人は、`c:` 付きと無しの両方を入れる）。

```json
["twitcasting_jp", "another_user"]
```

次の収集で図鑑とガチャから外れ、以後は収録されない。サイトは `excluded.json` も読み込み、すでに引いた人のブラウザにある
そのカードの名前・アイコン・紹介文も「掲載終了」の表示に置き換えて、保存データからも消す（図鑑の枚数と実績は変わらない）。
Google フォームなど別の窓口を使う場合は `site/config.js` の `optoutUrl` にURLを入れる。

## 設定を変えたいとき
| やりたいこと | 場所 |
|---|---|
| 排出率・レア度の割合・ポイント | `site/app.js` 冒頭の `R`、`COST10` など |
| 収集頻度 | `.github/workflows/collect-and-deploy.yml` の `cron` |
| 1回の収集量 | ワークフローの env に `MAX_REQUESTS` を追加 |
| デモ表示をやめる | `site/config.js` の `demoWhenEmpty: false` |

## 手元で試す
```sh
cd site && python3 -m http.server 8080
# http://localhost:8080 を開く（データが空ならデモ表示）

# 収集を手元で動かす場合
TWITCAS_CLIENT_ID=xxx TWITCAS_CLIENT_SECRET=yyy node scripts/collect.mjs
```

## 注意
ファンメイドの非公式サイト。ツイキャス（モイ株式会社）とは関係ない。

## 引いたカードの画像付きで共有する（share フォルダ）
`share/` は Vercel に置く小さなサービスで、Xなどで共有したときに「引いたカード」の画像を出す。

- `/c/<配信者ID>?r=<レア度>` … 共有用ページ。読み取りロボットにはカード画像を指定したページを返し、人はガチャ本体へ移動する
- `/i/<配信者ID>.png?r=<レア度>` … カード画像（1200×630）。収録データ（GitHub Pages の `data/streamers.json`）から名前・アイコン・サポーター数を読んで作る
- Vercel で、このリポジトリを読み込み、Root Directory を `share` にして公開する。`share/` を変更したときだけ作り直す
- 公開したURLを `site/config.js` の `shareBase` に入れると、ガチャの「Xでシェア」がこのURLを使うようになる
