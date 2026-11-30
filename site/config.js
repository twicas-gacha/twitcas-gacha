// サイトの設定。必要に応じて書き換える
window.GACHA_CONFIG = {
  // 掲載停止の申請先。空なら GitHub Pages のURLから自動で GitHub の申請フォーム（Issue）を開く。
  // Googleフォームなどを使う場合はそのURLを入れる
  optoutUrl: "",
  // GitHub リポジトリ（"ユーザー名/リポジトリ名"）。空なら URL から推測する
  repo: "",
  // 収集データが空のとき、架空の配信者でデモ表示するか
  demoWhenEmpty: true,
  // 表示するサポーター数の下限（収集側の MIN_SUPPORTERS が優先される）
  minSupporters: 50,
};
