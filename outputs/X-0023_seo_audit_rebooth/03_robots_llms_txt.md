# 03 robots.txt と llms.txt

## robots.txt（現状 ✅ 基本OK）

**URL**: https://rebooth.co.jp/robots.txt

```
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

Sitemap: https://rebooth.co.jp/sitemap.xml
Sitemap: https://rebooth.co.jp/sitemap.rss
```

### 評価

| 項目 | 判定 | コメント |
|------|------|----------|
| クロール許可 | ✅ OK | `/wp-admin/` のみDisallow。一般ページはすべてクロール可能 |
| サイトマップ指定 | ✅ OK | XMLサイトマップとRSSの両方を指定 |
| クロール遅延（Crawl-delay） | ⚠️ 任意 | 大規模サイトではないので必須ではない |
| クリーンパラメータ | ⚠️ 任意 | WordPressは不要 |

### 改善提案（任意）

SEOに直接影響しないが、念のため以下を追加してもよい:

```
# Crawl-delay（サーバー負荷軽減、任意）
Crawl-delay: 10

# 管理画面・ログイン関連は念のためブロック
Disallow: /wp-login.php
Disallow: /wp-register.php
```

## llms.txt（新規作成）

**llms.txt** はLLM/AI検索向けのサイト概要ファイル。Google・Bing・SearchGPT等が参照する。現在存在しないため新規作成を推奨。

### 下書き

```markdown
# Reブース | 再利用できる展示会ブース
> デザイン性と再利用性を両立する、再利用可能な展示会ブースの制作・提供

## 会社概要
- 運営: 株式会社オージャスト
- URL: https://rebooth.co.jp/
- 所在地: 大阪府大阪市（TO CONFIRM: 正確な住所）

## 主要ページ
- トップページ: https://rebooth.co.jp/
- 実績一覧: https://rebooth.co.jp/works-top/
- コラム: https://rebooth.co.jp/column/
- お客様インタビュー: https://rebooth.co.jp/reviews/
- 会社情報: https://rebooth.co.jp/company/
- お問い合わせ: https://rebooth.co.jp/contact/
- 選ばれる理由: https://rebooth.co.jp/why-choose-us/
- リブースについて: https://rebooth.co.jp/about/

## 特徴
- 再利用可能な展示会ブースの設計・制作
- 高いデザイン性とコスト削減の両立
- 廃棄ゼロ・CO2約77%削減・木工比コスト約40%減
- 全国の展示会に対応

## Affiliated pages（関連ページ）
- コーポレートサイト: https://orgiast.jp/
- プライバシーポリシー: https://www.orgiast.jp/policy
```

### 設置方法

WordPressのルートディレクトリ（`public_html/`）に `llms.txt` として設置。  
AIOSEOのカスタムファイル機能があればそこから、なければFTP等でアップロードする。

## サイトマップ（現状 ✅ 良好）

**構成**: 15の子サイトマップを持つサイトマップインデックス

| 子サイトマップ | 対象 | 最新更新 |
|---------------|------|----------|
| post-sitemap.xml | 記事（コラム） | 2026-12-02 |
| page-sitemap.xml | 固定ページ | 2026-11-29 |
| works-sitemap.xml | 実績（カスタム投稿） | 2026-10-26 |
| reviews-sitemap.xml | お客様インタビュー | 2026-09-16 |
| news-sitemap.xml | お知らせ | 2026-10-28 |
| その他9件 | タクソノミー（会場・サイズ・業種等） | — |

### 評価

| 項目 | 判定 |
|------|------|
| サイトマップインデックス形式 | ✅ 適切 |
| カスタム投稿タイプの網羅 | ✅ works・reviews を含む |
| タクソノミーの網羅 | ✅ 業種・会場・サイズ・価格帯・レイアウト・色・装飾 |
| 最終更新日の記録 | ✅ あり |

改善点は特に無し。定期的な更新を継続。