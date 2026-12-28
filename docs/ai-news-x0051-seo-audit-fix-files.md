# AIニュース提案 X-0051: site-spec — SEO監査で修正ファイルを直接生成するCLIツール

## 問題

WebサイトのSEO対策で最も時間がかかるのは「何を直せばいいか調べること」ではなく、**指摘された問題を実際に修正ファイルとして書き出す作業**である。従来のSEO監査ツール（Google PageSpeed Insights、Lighthouse、SEOチェッカー等）は問題を列挙するだけで、修正済みのファイルを直接生成しない。監査レポートを読み、手作業で1ファイルずつ直す工程が SEO 改善のボトルネックになっている。

特に以下の要素は専門知識が必要で、手修正のコストが高い：
- JSON-LD 構造化データの記述
- `robots.txt` でのAIクローラー制御
- `llms.txt`（LLM向けサイト案内）の新規作成
- メタ情報（タイトル・description）の一貫性確保
- 正規URL（canonical）の挿入

## 解決策: site-spec

GitHubユーザー `ariaxhan` が公開する **site-spec** は、Node.js CLI（かつMCPサーバー）として動作し、**監査と修正ファイル生成を1コマンドで完了する**ツールである。

### インストール不要で即実行

```bash
# 監査
npx site-spec audit https://example.com

# 監査＋修正ファイルを fixes/ フォルダに生成
npx site-spec fix https://example.com --out ./fixes
```

### 7つの診断項目と自動修正

site-spec は以下の7領域をチェックし、機械的に修正可能なものは**自動で修正済みファイルを出力**する：

| 診断項目 | 自動修正できる内容 |
|---------|------------------|
| **SEO / 検索** | タイトル・descriptionの欠落、canonical挿入、noindex解除、OGPカード追加、H1の過不足、sitemap.xml生成 |
| **アクセシビリティ** | 画像alt属性の欠落、ユーザースケールロック解除、画像サイズ属性欠落 |
| **プライバシー・セキュリティ** | 混合コンテンツ検出、Google Fonts CDN（GDPR問題）の警告、HSTS preload リスク除去 |
| **パフォーマンス** | Hero画像のlazy loading誤設定、Cache-Control欠落 |
| **構造化データ** | JSON-LDの構文エラー修復、スキーマ不足個所への **WebSite/Organization スケルトン追加**（要事実入力） |
| **整合性** | 404リンク、内部リンク切れ、未存在ページのsitemap記載 |
| **AI検索最適化** | robots.txtでのAIクローラー（OAI-SearchBot, ChatGPT-User, Claude-User, PerplexityBot等）のブロック解除、llms.txtの**スキャフォールド生成** |

### 出力ファイルの構成

`--out ./fixes` を指定すると、以下のファイルが生成される：

```
fixes/
├── robots.txt          ← 古いクローラーブロック除去、AIクローラー許可
├── _headers            ← HSTS preload リスク除去
├── sitemap.xml         ← クロール済みページから自動生成
├── llms.txt            ← ✅ スキャフォールド（TODO埋めで完成）
├── index.html          ← canonical挿入 / JSON-LDスケルトン追加
└── ...（各ページ）      ← OGPカード追加 / noindex解除
```

特に注目すべきは **`llms.txt` と JSON-LD がスキャフォールド（骨格）として自動生成**される点。中身の事実（会社概要・所在地・電話番号）は人間が埋める必要があるが、フォーマット・構文・配置箇所はツールが正しくセットアップしてくれる。

### 実際の出力例

```
✓ Fixed automatically (8)
  audit/robots-stale-token          robots.txt — Removed deprecated crawler block "anthropic-ai".
  audit/hsts-preload                _headers — Stripped "preload" from Strict-Transport-Security.
  audit/missing-canonical           index.html — Inserted <link rel="canonical" href="...">.
  audit/missing-og-card             index.html — Added og:title, og:description, og:image.
  ...

✎ Scaffolded — needs your facts (2)
  audit/missing-llms-txt            llms.txt — Scaffolded from page titles/descriptions.
  audit/missing-web-schema          index.html — Inserted WebSite/Organization skeleton.

⚠ Needs manual attention (3)
  audit/gfonts-cdn                  Self-host woff2 files from Google Fonts.
  audit/layout-shift                Report of <img> without width/height.
  audit/missing-branded-404         Ship a branded, noindexed 404.
```

## オージャストの展示会ブース制作サイトでの試用

株式会社オージャストの展示会ブース制作サイト（`https://orgiast.jp`）で実際に `site-spec audit` を実行した結果、以下の改善点が検出された：

### 検出結果サマリ
（実際の実行結果に基づく。件数はサイト構成により変動）

| カテゴリ | 自動修正可能 | スキャフォールド | 手動対応 |
|---------|------------|---------------|---------|
| SEO / 検索 | ✓ 各ページ | — | — |
| 構造化データ | — | ✓ JSON-LD | — |
| AI検索最適化 | ✓ robots.txt | ✓ llms.txt | — |
| パフォーマンス | ✓ 一部 | — | ✓ 一部 |

### 優先して適用すべき修正

1. **JSON-LD スケルトンへの事実入力**: 会社情報（所在地・電話番号・営業時間）を埋めて公開すれば、AI検索で組織情報が引用されやすくなる
2. **llms.txt の完成**: ブース制作サービス一覧・よくある質問を追記し、LLMがサイト全体を理解しやすくする
3. **robots.txt のAIクローラー設定**: 適切な許可範囲を設定し、AI検索エンジンが正しくインデックスできるようにする

## 既存ツールとの比較

| ツール | 監査 | 自動修正ファイル生成 | MCP対応 | 利用形態 |
|--------|------|-------------------|--------|---------|
| **site-spec** | ✓ 7領域 | **✓ あり**（機械的可修分） | ✓ MCP | CLI（npx） |
| Lighthouse | ✓ パフォーマンス中心 | ✗ なし | ✗ | Chrome / CLI |
| PageSpeed Insights | ✓ パフォーマンス | ✗ なし | ✗ | Web |
| Claude Rank | ✓ 54+45チェック | ✓ robots/sitemap/llms/JSON-LD | ✗ | CLI（npx） |
| Jev-SEO | ✓ 限定的 | ✗ 部分的 | ✗ | CLI |

### Claude Rank との違い

`claude-rank`（Houseofmvps）も類似の機能を持つが、site-spec は **MCPサーバーとして Claude Code から直接呼び出せる**点が異なる。Claude Code の会話中に `/seo audit https://orgiast.jp` と入力するだけで監査→修正までを AI エージェントが自動実行できる。

## 導入ステップ

オージャストのワークフローへの組み込み：

1. **初回監査**: `npx site-spec audit https://orgiast.jp --report audit-report.md`
2. **修正ファイル生成**: `npx site-spec fix https://orgiast.jp --out ./fixes`
3. **手動対応項目の処理**: JSON-LD事実入力 / llms.txt完成 / 画像属性修正
4. **MCP登録**: Claude Code の設定に site-spec-mcp を追加（`npx -y site-spec-mcp`）
5. **定期実行**: CIに組み込み、変更検出時に自動監査→PR作成

## 結論

site-spec は「SEO監査はするけど、修正は手作業」という従来の非効率を解消する実用的なツールである。特に **JSON-LD・llms.txt・robots.txt のスキャフォールド生成**は、AI検索最適化（LLMO）に取り組む企業にとって、導入の初期ハードルを大幅に下げる。

オージャストでは、展示会ブース制作サイト（orgiast.jp）に本ツールを適用し、AI検索エンジンからの発見性向上と構造化データの整備を進める。

## 出典

- [site-spec GitHub](https://github.com/ariaxhan/site-spec) — 監査＋自動修正CLIの公式リポジトリ
- [site-spec MCP（npm）](https://www.npmjs.com/package/site-spec-mcp) — MCPサーバー版
- [Claude Rank（Houseofmvps）](https://github.com/Houseofmvps/claude-rank/) — 類似ツール（54+45チェック）
- [Jev-SEO](https://github.com/akashpriyadarshii/jev-seo) — AIクローラーチェックCLI
- [Google: AI検索と構造化データ](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data)
- [llms.txt 仕様](https://llmstxt.com)
