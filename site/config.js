// サイトの設定。必要に応じて書き換える
window.GACHA_CONFIG = {
  // 掲載停止の申請先。空なら GitHub Pages のURLから自動で GitHub の申請フォーム（Issue）を開く。
  // Googleフォームなどを使う場合はそのURLを入れる
  optoutUrl: "",
  // GitHub リポジトリ（"ユーザー名/リポジトリ名"）。空なら URL から推測する
  repo: "",
  // 収集データが空のとき、架空の配信者でデモ表示するか
  demoWhenEmpty: true,
  // 引いたカードの画像付きで共有するためのサービス（share フォルダを Vercel に置いたURL）。
  // 空なら、共通の画像（ogp.jpg）で共有する
  shareBase: "",
  // 表示するサポーター数の下限（収集側の MIN_SUPPORTERS が優先される）
  minSupporters: 50,
  // 「サイト制作者」の欄に出す内容。アイコンは収録データにツイキャスIDの人がいればそのアイコンを使い、
  // いなければ icon の画像を使う
  maker: {
    name: "さく",
    description: "ツイキャス配信者",
    twitcastingId: "saku_0_05",
    x: "https://x.com/saku_0_05",
    icon: "https://imagegw02.twitcasting.tv/image3s/img-twitcasting.s3-us-west-1.amazonaws.com/ee/0c/6ab7200120279_64.jpg",
  },
};
