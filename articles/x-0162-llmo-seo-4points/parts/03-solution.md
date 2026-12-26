# 解決：4つの基礎改修——H1・見出し・構造化データ・クローラー確認

## 改修1：H1タグを「地域名＋業種」の形式へ最適化

H1タグはページの主題を宣言する最も重要なHTML要素である。AIクローラーはH1を「このページが何についてのページか」の主要なシグナルとして扱う。

**最適化の基本パターン**：

```
<!-- ✅ 地域名＋業種＋サービス内容 -->
<h1>大阪の展示会ブース制作なら｜株式会社オージャスト</h1>

<!-- ✅ さらに具体的に -->
<h1>東京・大阪の展示会ブース制作・設計・施工｜株式会社オージャスト</h1>
```

**ポイント**：
- 地域名は実際にサービスを提供しているエリアに限定する
- 業種・サービス内容を具体的なキーワードで表現する
- ブランド名は補足的に配置する（主題ではない）
- 1ページにH1は1つだけ

## 改修2：サービスページに見出し構造（H2）を設計・分割

見出し構造がないページに対し、提供サービスごとにH2を設定する。AIが情報をカテゴリごとに理解できるようになる。

**設計パターン（展示会ブース制作の場合、9つのH2）**：

| # | H2見出し | 目的 |
|---|---------|------|
| 1 | 展示会ブース制作の流れ | プロセス全体を俯瞰 |
| 2 | 小規模ブース（〜30小間）の制作実績 | 規模別の実例 |
| 3 | 中規模ブース（30〜100小間）の制作実績 | 規模別の実例 |
| 4 | 大規模ブース（100小間〜）の制作実績 | 規模別の実例 |
| 5 | 業種別の展示会ブース事例 | 業種ごとのアプローチ |
| 6 | ブースデザインのバリエーション | デザインの選択肢 |
| 7 | 展示会ブース制作の料金体系 | 予算感の提示 |
| 8 | よくある質問（Q&A） | 疑問解消 |
| 9 | お問い合わせ・見積もり依頼 | 次のアクション |

**ポイント**：
- H2は9つ前後を目安に、情報を過不足なく分割する
- 各H2の下にH3を使ってさらに細分化してもよい
- 訪問者の情報探索の流れに沿って順序を設計する

## 改修3：構造化データ（JSON-LD）の実装

所在地・営業時間・提供サービスなどの基本情報を、構造化データとしてマークアップする。

**実装例（JSON-LD / LocalBusiness）**：

```json
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "name": "株式会社オージャスト",
  "description": "展示会ブースの企画・設計・制作・施工",
  "url": "https://www.orgiast.jp",
  "telephone": "06-XXXX-XXXX",
  "email": "info@orgiast.jp",
  "address": {
    "@type": "PostalAddress",
    "addressLocality": "大阪市",
    "addressRegion": "大阪府",
    "addressCountry": "JP"
  },
  "openingHoursSpecification": {
    "@type": "OpeningHoursSpecification",
    "dayOfWeek": ["Monday","Tuesday","Wednesday","Thursday","Friday"],
    "opens": "09:00",
    "closes": "18:00"
  },
  "areaServed": [
    {"@type": "City", "name": "大阪"},
    {"@type": "City", "name": "東京"},
    {"@type": "City", "name": "名古屋"}
  ],
  "priceRange": "¥¥¥"
}
</script>
```

**ポイント**：
- Googleの構造化データテストツールでバリデーションする
- 実際の情報と食い違いがないようにする（正確性が最重要）
- LocalBusiness、Service、Product、FAQPageなど、ページの内容に合ったタイプを選ぶ

## 改修4：AIクローラーのアクセス確認

サーバーおよびシステム側でAIクローラーのアクセスが遮断されていないかを精査する。

**確認手順**：

**① robots.txtの確認**
```txt
User-agent: GPTBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: CCBot
Allow: /
```

主要なAIクローラーのユーザーエージェント：
- `GPTBot` — OpenAI（ChatGPT）
- `Google-Extended` — Google（AI Overviews等）
- `CCBot` — Common Crawl（LLM学習データ）
- `Claude-Web` — Anthropic（Claude）
- `PerplexityBot` — Perplexity
- `cohere-ai` — Cohere

**② WAF/レート制限の確認**
- AIクローラーは短時間に多数のリクエストを送ることがある
- WAFのルールがAIクローラーのユーザーエージェントを遮断していないか確認する
- レート制限が厳しすぎると正当なクローラーもブロックされる

**③ サーバーログの確認**
- AIクローラーのアクセスログが記録されているか
- ステータスコードが200（成功）以外になっていないか
- 403（Forbidden）や429（Too Many Requests）が多数あれば遮断されている可能性が高い

**④ 実際にAIに「読ませてみる」検証**
- ChatGPTやPerplexityで自社サイトのURLを開いて、内容が正しく読み取れているか確認する
- 各AIの「サイトを読ませる」機能で、意図した情報が抽出されるかテストする
