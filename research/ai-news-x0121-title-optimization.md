# X-0121: 1ページ目で押されない記事はタイトルと説明だけ直す

## 概要

Google Search Console で「表示されているのに押されていない」ページ
（掲載順位1〜3位、表示20回以上、CTRが低い）を特定し、
実際のクエリをタイトル前半に組み込むことでCTRを改善する。

## 前提

- ブース費用・施工事例ページが検索結果の1〜3位に表示されている
- タイトルに実際のクエリ（例: コスパ・納期）が入っていないため押されていない
- 本文は触らず、タイトルとメタ説明だけを直す
- 13日後にGSCでクリック・CTRの変化を比較する

## 手順

### 1. GSCデータ取得（ブロッカーあり）

```bash
node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" --days 28
```

**ブロッカー**: SA鍵（sheets-sa.json）に Search Console の権限が付与されていない。
`aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com` を
Google Search Console のオーナーまたはユーザーとして追加する必要がある。

**代替手段**: Google Search Console UI から手動エクスポート:
1. Search Console → 検索結果 → 過去28日
2. ＋新規 → ページ完全一致でURLを1つずつ追加
3. タブを「クエリ」に切り替え
4. 列: クリック・表示回数・CTR・掲載順位 を全てオン
5. 掲載順位を昇順ソート
6. 表示20回以上、順位1〜3位の語を抽出

### 2. タイトル改善案の生成

```bash
node tools/x0121-title-optimizer.mjs --gsc-csv seo/Queries.csv [--format markdown|json]
```

### 3. タイトルの書き換え

- 改善案をタイトル前半へ（スマホ切れ対策で32字前後）
- 年月や料金は残す
- 本文は触らない

### 4. 13日後の比較

- 同じGSCデータ取得手順で再取得
- 各ページのCTR変化を測定
- x0121-title-optimizer.mjs の測定テンプレートを使用

## 実装

### tools/x0121-title-optimizer.mjs

GSC CSVデータから改善候補を抽出するツール:

- `--gsc-csv <path>`: GSCクエリCSV（export-search-console.mjs 出力互換）
- `--pages-csv <path>`: GSCページCSV
- `--mock`: モックデータでテスト
- `--format markdown|json`: 出力形式
- `--limit <n>`: 出力件数

出力:
- 改善候補一覧（ページごとのトップクエリ、IMP、現行CTR）
- 改善案タイトル（クエリを前方配置、32字制限考慮）
- 13日後比較テンプレート

### ブロッカー

GSC API の呼出（export-search-console.mjs）は SA鍵の Search Console 権限付与が必要。
権限付与後、以下でデータ取得可能:

```bash
npm install googleapis  # インストール済み
node seo/export-search-console.mjs --site "sc-domain:orgiast.jp" --days 28
```

## 期待効果

- 掲載順位1〜3位でCTR 5〜10%未満のページが対象
- タイトル改善によりCTR 1.5〜3倍が期待される（業界平均）
- 例: CTR 5% → 10%（IMP 1,000ならクリック50→100）
