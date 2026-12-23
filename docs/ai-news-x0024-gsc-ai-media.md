# X-0024 一次情報・画像動画 × GSC生成AIレポート

## 結論

事例ページに一次情報（施工・会期中の動線・来場体験）と写真・動画を構造化データ付きで載せる。GSC生成AIレポートの Pages と URL フィルタ `/event/` でクリック・CTRを月次比較する。これは順位を約束する施策ではない。

## 4主張の検証

| # | 投稿の主張 | 判定 | 一次情報の原文 | 出典 | 日付 |
|---|---|---|---|---|---|
| 1 | AIモードのクエリは従来の約3倍の長さ | 正しい（米国・Google社内データ。独立検証なし） | "the average AI Mode search is triple the length of a traditional Search query" | https://blog.google/products-and-platforms/products/search/ai-mode-us-insights/ | 2026-05-19 |
| 2 | AIモード検索の5人に1人はテキスト以外（画像・音声・ドキュメント） | 誤り→訂正: 米国で「6件に1件超」が音声か画像。ドキュメントは記載なし | "More than one in six searches in the U.S. now use voice or images, with image searches growing over 40% month-over-month." | 同上 | 2026-05-19 |
| 3 | Favoritesに入れられると検索やAI回答で優先表示されやすい | 誤り→訂正: 機能名は Preferred Sources（優先ソース）。Top Stories では選んだサイトの記事が多く出る。AI Overviews/AI Mode では選んだサイトのリンクに「Preferred」ラベルが付くだけで、順位を上げるとは書かれていない。新しいコンテンツを出すサイトなら対象。Google発表で「クリックされる率が2倍」 | "starting today, it's coming to AI Overviews and AI Mode, so you'll be able to easily spot links in AI responses from the sources you've already selected" / "Just like in Top Stories, your Preferred Sources will be clearly labeled to stand out." / "Any website that publishes fresh content is eligible." / "people are twice as likely to click through to a Preferred Source" | https://blog.google/products-and-platforms/products/search/original-high-quality-content-search/ | 2026-05-27 |
| 4 | 生成AIパフォーマンスで表示に加えクリック数と平均CTRが見える | 正しい: 指標は Clicks・Impressions・CTR（掲載順位はなし）。対象は AI Overviews と AI Mode。Search Labs と Gemini アプリは対象外。2026-08-31 に全サイトへ展開。Pages ディメンションと URL フィルタあり。Export ボタンあり。API は記載なし。検索タイプに「Web: text-based」「Web: multimodal」 | "CTR (click-through rate): The click count divided by the impression count." / "As of August 31, 2026, we've rolled out these insights to all websites worldwide." / "provides an export button to download both the chart and table data" | https://support.google.com/webmasters/answer/16984139?hl=en / https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports | 2026-06-03（ブログ） |

## 現状監査

- orgiast.jp の事例は WordPress の `/event/<投稿ID>`。WP REST (`/wp-json/wp/v2/event`) は 302 で閉じているため、HTML取得で監査する。
- 展示会ブース事例（タイトルに「展示会（Re:ブース）」）: `/event/7317`, `/event/7320`, `/event/7564`, `/event/7384`, `/event/7390`, `/event/7456`, `/event/7396`, `/event/7354`。
- `/event/7623` は JSON-LD が3ブロックあるが、Article・ImageObject・VideoObject・BreadcrumbList はない。本文の `*_censored.jpg` は `alt=""`、動画は0。Jetpack の `<img>` と `<noscript>` の重複は `wp-image-<ID>` または正規化srcで1枚と数える。
- この席は GSC API のSA鍵がなく利用不可。GSC画面の Export CSV を入力にする。

## 事例ページへの載せ方

Driveの案件フォルダ「08_現場（写真・日報）」「設営中写真」、学会の「小間割（動線あり）」PDFなどから候補を集める。スタッフの作業チェック写真や主催者資料は掲載許可なしに使わない。既存ページと同じ匿名化基準（`*_censored.jpg`、社名は許可がある場合のみ）を守る。

1. manifestを記入する。
2. `generate` を実行し、`.check.md` に問題がないことを確認する。
3. WordPress編集画面のカスタムHTMLブロックへ `.block.html` とJSON-LDを貼る。貼り付けは人が行い、本ツールはサイトへ書き込まない。
4. [Google リッチリザルトテスト](https://search.google.com/test/rich-results)で確認する。
5. `audit <URL>` で反映を確認する。

## GSCでの測り方

[生成AIパフォーマンス](https://search.google.com/search-console/performance/search-analytics/ai)でプロパティを選び、クリック数・表示回数・平均CTRをオンにする。「ページ」タブ →「＋新規」→「ページ」→「URLを含む `/event/`」を設定する。画像由来を分ける場合は検索タイプ「Web: multimodal」を使う。右上からCSVをエクスポートし、次を実行する。

```bash
node seo/x0024-case-media.mjs gsc-compare --before <変更前28日.csv> --after <変更後28日.csv> --filter /event/
```

表示回数が少ないとレポート自体が出ない。直近データは暫定値で、時刻は太平洋時間。通常の検索パフォーマンス（画像検索タイプ）も併用する。APIの記載がないため自動化はCSV経由とする。SA鍵配置後も Search Analytics API で生成AIの内訳が取れるかは未確認。

## Preferred Sourcesの扱い

新しいコンテンツを出すサイトが対象なので、事例ページを定期的に更新・追加する。「AI回答で優先表示」は根拠がないため社外資料に書かない。

## 未完・人の判断が要る点

- 新規写真の掲載許可（クライアント）
- 動画素材の有無（Driveで候補未発見。Instagram公開投稿の再利用は要確認）
- WordPressへの貼り付け
