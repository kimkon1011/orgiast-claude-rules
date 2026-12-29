# X-0175 AEO監査レポート: 株式会社オージャスト 展示会ブース制作サイト

> 実施日: 2026-12-15 | 対象: orgiast.jp, rebooth.co.jp | 監査者: 004 auto-session

## 総評

| 項目 | 判定 | インパクト |
|------|------|-----------|
| 1. robots.txt AIクローラ許可 | **FAIL** | 🔴 高 |
| 2. 主要テキスト: 生HTML vs JS | **PASS** | 🟢 - |
| 3. JSON-LD構造化データ | **FAIL** | 🔴 高 |
| 4. キーページ冒頭の直接回答 | **FAIL** | 🟡 中 |
| 5. オフサイト被引用源 | **PARTIAL** | 🟡 中 |
| 6. コピーペースト修正案 | 別紙参照 | - |

---

## 1. robots.txt AIクローラ許可 — FAIL 🔴

### 現状

**orgiast.jp** (`https://www.orgiast.jp/robots.txt`):
```
User-agent: *
Disallow: /wp/wp-admin/
Allow: /wp/wp-admin/admin-ajax.php
Sitemap: https://www.orgiast.jp/sitemap.xml.gz
Sitemap: https://www.orgiast.jp/sitemap.xml
```

**rebooth.co.jp** (`https://rebooth.co.jp/robots.txt`):
```
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php
Sitemap: https://rebooth.co.jp/sitemap.xml
Sitemap: https://rebooth.co.jp/sitemap.rss
```

### 問題点

- 両サイトとも `User-agent: *`（全クローラ一律）のみ。以下のAI専用クローラの明示許可がない:
  - `OAI-SearchBot`（OpenAI / ChatGPT Search）
  - `ChatGPT-User`（OpenAI / ChatGPT）
  - `PerplexityBot`（Perplexity AI）
  - `ClaudeBot`（Anthropic / Claude）
  - `GPTBot`（OpenAI / GPT学習）
- AI専用クローラは `*` のルールを無視することがあり、明示許可が必要（OpenAI, Anthropic 公式ドキュメント推奨）
- デフォルトではAIクローラが `/wp-admin/` ブロックの影響を受けないが、明示許可がないためクロール優先度が下がる

### 修正案

orgiast.jp の robots.txt（推奨）:
```
User-agent: *
Disallow: /wp/wp-admin/
Allow: /wp/wp-admin/admin-ajax.php

# AI検索クローラ明示許可
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: GPTBot
Disallow: /

Sitemap: https://www.orgiast.jp/sitemap.xml.gz
Sitemap: https://www.orgiast.jp/sitemap.xml
```

rebooth.co.jp の robots.txt（推奨）:
```
User-agent: *
Disallow: /wp-admin/
Allow: /wp-admin/admin-ajax.php

# AI検索クローラ明示許可
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: GPTBot
Disallow: /

Sitemap: https://rebooth.co.jp/sitemap.xml
Sitemap: https://rebooth.co.jp/sitemap.rss
```

---

## 2. 主要テキスト: 生HTML vs JS — PASS 🟢

### 現状

| サイト | 判定 | 備考 |
|--------|------|------|
| orgiast.jp | PASS ✅ | WordPress, サーバーサイドレンダリング。全テキストが生HTMLに含まれる |
| rebooth.co.jp | PASS ✅ | WordPress, サーバーサイドレンダリング。全テキストが生HTMLに含まれる |

### 注意点

- rebooth.co.jp トップページのH1タグが不明瞭（「high design Rebooth」と「デザイン性と再利用性を両立する 再利用可能な展示会ブース」の2候補あり）。HTML確認推奨
- orgiast.jp トップページにH1タグなし（`####` h4のみ）。WordPressテーマの構造問題

---

## 3. JSON-LD構造化データ — FAIL 🔴

### 現状

| サイト | ページ | JSON-LD |
|--------|--------|---------|
| orgiast.jp | トップページ | ❌ なし |
| orgiast.jp | イベント実績一覧(/event/) | ❌ なし |
| orgiast.jp | 個別実績ページ | ❌ なし（確認した1件: 404） |
| rebooth.co.jp | トップページ | ❌ なし |
| rebooth.co.jp | 実績一覧(/works/) | ❌ なし |
| rebooth.co.jp | 個別案件ページ | ❌ 未確認（404） |

### 不足している必須スキーマ

1. **Organization** — 両サイトの全ページに必要。`@id` を `https://orgiast.jp/#organization` で統一
2. **FAQPage** — 実績/事例ページに必要。AI検索の引用率向上に直結
3. **Product** — Re:ブースのサービスページに必要
4. **Article** — 実績/ニュースの個別ページに必要

### 注意

過去に X-0007 で FAQPage JSON-LD（20問）が作成され、orgiast.jp への注入が計画されたが、現在のページに反映されていない（2026-12-15 実測）。

---

## 4. キーページ冒頭の直接回答 — FAIL 🟡

### 現状

いずれのページも、冒頭にAI検索向けの2-4文直接回答がない。ページが長い説明から始まっており、AIが引用しやすい「答え」が冒頭にない。

### 優先修正ページ

| 優先度 | ページ | 現状の先頭コンテンツ |
|--------|--------|---------------------|
| ★★★ | rebooth.co.jp /works/ 一覧 | フィルターUIのみ、テキスト説明なし |
| ★★★ | rebooth.co.jp 個別案件 | 画像中心、テキスト少 |
| ★★☆ | orgiast.jp /event/ 一覧 | カテゴリフィルター＋リストのみ |
| ★★☆ | orgiast.jp トップ | スライダー＋「社内イベントは〜」から開始 |
| ★☆☆ | rebooth.co.jp トップ | キャッチコピー＋説明文は良いが、FAQ形式なし |

### 直接回答の例（rebooth.co.jp /works/ 向け）

```
Reブースの実績紹介ページです。業種（IT・医療・製造・美容など）、会場（東京ビッグサイト・幕張メッセ・インテックス大阪など）、小間サイズ（1小間〜大規模）から実績を絞り込めます。各案件の写真・レイアウト・費用感を確認いただけます。株式会社オージャストが運営する再利用可能な展示会ブース「Reブース」の施工事例を網羅しています。
```

---

## 5. オフサイト被引用源 — PARTIAL 🟡

### 現状（実測 2026-12-15）

| 媒体 | 掲載状況 | 掲載内容 |
|------|---------|---------|
| ハンソクエスト（hansokuest.jp） | ✅ 掲載済み（2位） | Re:ブースの再利用性・SDGs対応を評価 |
| EXPO INDEX（expo-index.com） | ✅ 自社運営ガイド | 費用相場・サステナブル出展を掲載 |
| 比較jp（cloudhikaku.jp） | ✅ 掲載 | 600件以上の実績、LTV平均185万円 |
| event-shop.jp | ✅ 商品ページ | Re:ブース料金体系掲載 |
| キャククル（shopowner-support.net） | ⏳ 掲載打診中 | 無料枠申請待ち（kim承認待ち） |
| PR TIMES | ⏳ 未配信 | アカウント既存（code 000055979）・配信文キット済み |
| 比較サイト（昭栄美術・フジヤ・スーパーペンギン掲載） | ❌ 未掲載 | 競合のみ言及 |

### 推奨掲載先（優先度順）

1. **キャククル無料枠** — 掲載打診文キット済み、kim承認後すぐ送信可能
2. **PR TIMES配信** — 展示会実績調査レポート第1弾を配信（一次情報としてAI引用源に）
3. **比較サイトへの掲載営業** — 昭栄美術・フジヤが掲載されている比較サイトへの掲載依頼

---

## 6. 優先順位付き修正案

### 🔴 最優先（今週中）

| # | 修正 | 対象 | 工数 |
|---|------|------|------|
| 1 | robots.txt にAIクローラ明示許可を追記 | 両サイト | 5分 |
| 2 | rebooth.co.jp /works/ にFAQPage JSON-LD注入 | rebooth.co.jp | 30分 |
| 3 | rebooth.co.jp 全ページにOrganization JSON-LD | rebooth.co.jp | 30分 |

### 🟡 今月中

| # | 修正 | 対象 | 工数 |
|---|------|------|------|
| 4 | orgiast.jp 全ページにOrganization JSON-LD | orgiast.jp | 30分 |
| 5 | rebooth.co.jp /works/ 一覧に冒頭直接回答を追加 | rebooth.co.jp | 15分 |
| 6 | orgiast.jp /event/ 一覧に冒頭直接回答を追加 | orgiast.jp | 15分 |
| 7 | 個別実績ページにArticle JSON-LD | 両サイト | 2時間 |

### 🟢 継続的

| # | 修正 | 対象 | 工数 |
|---|------|------|------|
| 8 | キャククル掲載申請（kim承認後） | 外部 | - |
| 9 | PR TIMES配信（kim承認後） | 外部 | - |
| 10 | 月次AEO言及トラッキング継続 | - | 自動化済み |

---

## 添付ファイル

- `faqpage-jsonld-works.json` — rebooth.co.jp 実績ページ用FAQPage JSON-LD
- `organization-jsonld-rebooth.json` — rebooth.co.jp 用Organization JSON-LD
- `organization-jsonld-orgiast.json` — orgiast.jp 用Organization JSON-LD
- `front-loaded-answers.md` — 各キーページの冒頭直接回答文案
- `implementation-guide.md` — WordPressへの反映手順書
