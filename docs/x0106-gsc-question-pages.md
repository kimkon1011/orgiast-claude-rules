# X-0106: GSC質問クエリから作るブース選びページ

## 実装範囲

`tools/x0106-gsc-question-pages.mjs` はGSCのQueries CSVを読み、指定どおり `^(how|what|why|which|best)\s` に一致し、かつ展示会ブース意図を持つ行だけを抽出します。表示回数順のページmanifest、専用sitemap、IndexNow送信payloadを生成します。

```powershell
node tools/x0106-gsc-question-pages.mjs --gsc-csv seo/Queries.csv --out outputs/X-0106/site
```

ページ本文はmanifestの各行に対して作り、公開前に `validatePage()` を通します。必須条件は次のとおりです。

- 冒頭段落だけで質問へ直接回答する
- `config/x0091-booth-price-table.json` の正本に基づく数値価格を載せる
- `/contactus/` へのCTAを載せる
- alternative型は2案以上の比較、best型は3項目以上の選定リストを載せる
- 既存URLと同じ検索意図なら新規ページを作らず既存ページを更新する

## 検索エンジン発見性

- `sitemap-x0106.xml` は生成対象URLだけを列挙し、サイトのsitemap indexから参照させる。
- `indexnow.json` はBingおよびIndexNow参加検索エンジン向けpayload。Braveは独自の公開URL送信APIを提供していないため、サイトマップ、クロール可能な内部リンク、IndexNow参加経路をサイト側実装とする。
- 外部送信は本ツールでは行わない。公開完了後に実在URLだけを送信する。

## 2026-12-17のデータ状態

GSC APIのドメインプロパティは404、URLプロパティは通信失敗で、実Queries CSVを取得できなかった。リポジトリにあるCSVは明記されたサンプルのみであり、ページ乱造を避けるため公開ページは生成していない。APIが回復したら上記1コマンドで候補を固定し、公式サイトの既存ページと重複確認後に本文を作る。

## Claude API禁止の確認

この実装はローカルCSVの決定的処理のみで、LLM・検索APIを呼びません。`@anthropic-ai/sdk`、`api.anthropic.com`、`claude-*` モデルおよびClaudeへの自動フォールバックは追加していません。
