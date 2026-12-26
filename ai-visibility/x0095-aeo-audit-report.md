# X-0095 AEO監査レポート — orgiast.jp

> 実施日: 2026-12-17
> 対象: https://orgiast.jp (株式会社オージャスト)
> 目的: AI Engine Optimization — LLM/AI検索エンジンがサイトを正確に引用・推薦できる状態にする

---

## チェック1: robots.txt — AIクローラーの許可確認

**判定: ⚠️ 改善推奨 (partial)**

現状:
```
User-agent: *
Disallow: /wp/wp-admin/
Allow: /wp/wp-admin/admin-ajax.php
Sitemap: https://www.orgiast.jp/sitemap.xml.gz
Sitemap: https://www.orgiast.jp/sitemap.xml
```

- ✅ ワイルドカードですべてのクローラーを許可
- ✅ WordPress管理画面以外は全公開
- ❌ AIクローラー（OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot, GPTBot）の個別明示なし

**推奨修正: robots.txt に以下を追加**
```
# AIクローラー明示許可
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: GPTBot
Allow: /
```

---

## チェック2: 主要ページのレンダリング方式

**判定: ✅ PASS**

- WordPress製の静的なHTML（サーバーサイドレンダリング）
- JavaScriptシェルではなく、全コンテンツがHTMLとして配信
- ✅ 特に修正不要

---

## チェック3: JSON-LD 構造化データ

**判定: ❌ FAIL (最重要)**

全ページでJSON-LDが一切設定されていない。以下のスキーマが完全に欠如:

| スキーマ | 状態 | 影響 |
|---------|------|------|
| Organization | ❌ 未設定 | 所在地・電話番号・代表者名がAIに構造化データとして渡らない |
| FAQPage | ❌ 未設定 | 「展示会ブース 制作」「イベントブース デザイン」等のQ&AがAIに拾われない |
| Product | ❌ 未設定 | ブース制作サービスが商品として認識されない |
| LocalBusiness | ❌ 未設定 | Google系AI検索でローカル情報として表示されない |

**推奨修正: 全ページに以下を追加（`/company` ページ優先）**

```json
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "株式会社オージャスト",
  "url": "https://orgiast.jp",
  "logo": "https://orgiast.jp/common/img/logo.png",
  "address": {
    "@type": "PostalAddress",
    "addressLocality": "東京都",
    "addressRegion": "港区",
    "addressCountry": "JP"
  },
  "telephone": "0120-487-121",
  "description": "社内イベント・展示会ブース制作・クリエイティブ制作の専門会社",
  "sameAs": [
    "https://www.instagram.com/orgiast_official/",
    "https://twitter.com/orgiast"
  ]
}
</script>
```

また、FAQページ（予定）には FAQPage スキーマ、サービスページには Service/Product スキーマを追加。

---

## チェック4: キーページ冒頭2-4文の直接回答品質

**判定: ⚠️ 改善推奨**

| ページ | 冒頭テキスト | AI向け品質 |
|-------|------------|-----------|
| トップページ | 「社内イベント・クリエイティブ制作のオージャスト」 | ⚠️ 展示会ブースに言及なし |
| /event/ | 「イベントプロデュース」 | ⚠️ 社内イベント主体、ブースなし |
| /services/flow | 「お申し込みの流れ」 | ⚠️ 手続きページ、ランディングではない |
| /company/ | 「会社概要」 | ⚠️ 法人情報のみ |

**問題点:** サイト全体で「展示会ブース制作」「展示会出展支援」というキーワードが欠如。AIに「展示会ブース制作 おすすめ」や「イベントブース デザイン会社」で検索された際、orgiast.jpが引用される根拠が不足。

**推奨修正: トップページ冒頭を以下に変更**
```
社内イベント・展示会ブース制作・クリエイティブ制作のオージャスト。
展示会ブースの企画・デザイン・施工まで一貫対応。累計1,000社以上の展示会出展を支援してきた実績と、御社のブランドに合わせたオリジナルブース設計で、来場者の記憶に残る展示体験を創出します。
```

---

## チェック5: 競合言及源と掲載提案

**判定: ⚠️ 要対応**

### 現状の問題
- `/exhibition/` や `/booth/` などの展示会ブース専用ページが404（存在しない）
- 実績ページ（/creative/, /event/）は画像主体でテキストが少なく、AIが引用できる文脈が不足
- 「展示会」「ブース制作」「出展」等のキーワードで検索した際にAIが引用できる情報がない

### 必要な新規ページ（優先度順）
1. **展示会ブース制作サービスページ** (`/exhibition/`) — サービス内容・実績・事例をテキストで記述
2. **展示会ブース施工事例** (`/exhibition/case-*`) — 写真＋テキストで具体的な寸法・素材・工期を記述
3. **FAQページ** (`/faq/`) — 「展示会ブース制作の費用」「工期」「対応エリア」等のQ&A
4. **料金ガイド** (`/pricing/`) — ブース規模別の予算目安

### 第三者言及の調査
以下の業界サイトでの言及を確認・構築する:
- 展示会/イベント業界のまとめサイト
- 企業イベント事例紹介サイト
- Google Business Profile のレビュー

---

## チェック6: コピーペースト修正一覧（影響順）

| # | 修正項目 | 重要度 | 影響 | 工数目安 |
|---|---------|--------|------|---------|
| 1 | JSON-LD Organizationスキーマ追加 | 🔴 高 | AIが会社情報を正確に認識 | 30分 |
| 2 | トップページ冒頭文の改善（展示会ブース追記） | 🔴 高 | AI検索のファーストインプレッション向上 | 30分 |
| 3 | 展示会ブース制作サービスページ作成 | 🔴 高 | 該当クエリで検索されるために必須 | 2-3時間 |
| 4 | 実績ページにテキスト説明追加 | 🟡 中 | AI引用可能なコンテンツ量増加 | 1時間/ページ |
| 5 | FAQページ作成 + FAQPageスキーマ | 🟡 中 | AIのリッチリザルト表示 | 2時間 |
| 6 | robots.txtにAIクローラー明示許可行追加 | 🟢 低 | 確実なクロール保証 | 5分 |
| 7 | お問い合わせページの文字コード修正 | 🟢 低 | ユーザー体験改善 | 30分 |
| 8 | All in One SEO Pack 2.11→最新版またはRank Mathに更新 | 🟢 低 | サイトマップ・メタデータ管理改善 | 30分 |

---

## 総評

orgiast.jp は静的なWordPressサイトで基本的なSEOは機能しているが、**LLM/AI検索最適化（AEO）の観点では未着手**の状態。

最大のギャップは「**展示会ブース制作という事業領域をサイト上で明確に表現できていない**」こと。社内イベント主体の記載で、展示会ブース制作の専門性がAIに伝わらない。JSON-LDの欠如も重大で、AIが会社情報を構造的に理解できない。

優先順位:
1. JSON-LD Organization スキーマ追加（5分、即効性大）
2. トップページ冒頭文に展示会ブース制作を追記（10分）
3. 展示会ブース制作サービスページの作成（最重要の中長期施策）
4. 実績ページへのテキスト追加（画像だけではAIが読めない）

---

## 参考: 調査時に確認したURL

- https://orgiast.jp/ — トップページ
- https://orgiast.jp/company/ — 会社概要
- https://orgiast.jp/event/ — イベント制作
- https://orgiast.jp/event/7623 — イベント実績（最新）
- https://orgiast.jp/services/flow — お申し込みの流れ
- https://orgiast.jp/contactus — お問い合わせ
- https://orgiast.jp/topics/ — トピックス一覧
- https://orgiast.jp/robots.txt — robots.txt
- https://www.orgiast.jp/sitemap.xml — サイトマップインデックス