# X-0191: AIクローラー向け構造化データ完全テンプレート集

> **対象サイト**: 株式会社オージャスト (https://www.orgiast.jp)
> **作成日**: 2026-12-20
> **関連**: [[multimodal-guide.md]], [[uvp-definition.md]], [[passage-optimization-guide.md]], [[llmo-checklist.md]]

---

## 1. Organization（企業情報） — 全ページに配置

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "株式会社オージャスト",
  "alternateName": "Orgiast Inc.",
  "url": "https://www.orgiast.jp",
  "logo": "https://www.orgiast.jp/images/logo.png",
  "description": "展示会ブース制作の専門会社。企画・デザイン・施工・運営までワンストップ対応。最短2週間の短納期、年間200件以上の施工実績。",
  "foundingDate": "2008-04",
  "numberOfEmployees": {
    "@type": "QuantitativeValue",
    "value": "50"
  },
  "address": {
    "@type": "PostalAddress",
    "addressLocality": "東京都",
    "addressRegion": "中央区",
    "addressCountry": "JP"
  },
  "contactPoint": {
    "@type": "ContactPoint",
    "telephone": "+81-3-XXXX-XXXX",
    "contactType": "sales",
    "availableLanguage": ["Japanese"]
  },
  "sameAs": [
    "https://www.facebook.com/orgiast",
    "https://www.instagram.com/orgiast_official"
  ]
}
</script>
```

---

## 2. LocalBusiness（地域ビジネス） — トップページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "LocalBusiness",
  "@id": "https://www.orgiast.jp",
  "name": "株式会社オージャスト",
  "description": "展示会ブース制作・施工の専門会社。東京・大阪・名古屋の主要展示会場に対応。",
  "url": "https://www.orgiast.jp",
  "telephone": "+81-3-XXXX-XXXX",
  "email": "info@orgiast.jp",
  "areaServed": [
    {
      "@type": "City",
      "name": "東京都"
    },
    {
      "@type": "City",
      "name": "大阪府"
    },
    {
      "@type": "City",
      "name": "愛知県"
    }
  ],
  "priceRange": "¥¥",
  "image": "https://www.orgiast.jp/images/ogp.jpg"
}
</script>
```

---

## 3. Product（Re:ブースサービス） — Re:ブースLP

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "Re:ブース",
  "description": "リユース可能なモジュラーブースシステム。フルオーダーメイド品質をリーズナブルな価格で実現。3〜5回の再利用が可能。",
  "brand": {
    "@type": "Brand",
    "name": "Re:ブース"
  },
  "offers": {
    "@type": "Offer",
    "priceCurrency": "JPY",
    "price": "300000",
    "priceValidUntil": "2027-12-31",
    "itemCondition": "https://schema.org/NewCondition",
    "availability": "https://schema.org/InStock"
  },
  "category": "展示会ブース制作"
}
</script>
```

---

## 4. ImageGallery（画像ギャラリー） — 事例詳細ページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "ImageGallery",
  "name": "[クライアント名] [展示会名] ブース施工写真",
  "description": "[クライアント名]様の展示会ブース施工事例写真ギャラリー。全景・ディテール・施工中の写真を掲載。",
  "image": [
    {
      "@type": "ImageObject",
      "url": "https://www.orgiast.jp/images/cases/xyz-booth-overview.jpg",
      "name": "[クライアント名] [展示会名] ブース全景 - アイランドブース12小間",
      "description": "東京ビッグサイトに施工した[クライアント名]様の展示会ブース全景。青と白を基調としたデザイン。",
      "contentUrl": "https://www.orgiast.jp/images/cases/xyz-booth-overview.jpg",
      "width": "1200",
      "height": "800"
    },
    {
      "@type": "ImageObject",
      "url": "https://www.orgiast.jp/images/cases/xyz-booth-detail.jpg",
      "name": "[クライアント名] [展示会名] ブース照明ディテール",
      "description": "LED間接照明による空間演出のディテール写真。",
      "contentUrl": "https://www.orgiast.jp/images/cases/xyz-booth-detail.jpg",
      "width": "800",
      "height": "800"
    }
  ]
}
</script>
```

---

## 5. VideoGallery（動画ギャラリー） — 事例詳細ページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "VideoGallery",
  "name": "[クライアント名] [展示会名] ブース紹介動画",
  "video": [
    {
      "@type": "VideoObject",
      "name": "[クライアント名] 展示会ブース紹介 - オージャスト施工事例",
      "description": "[クライアント名]様の展示会ブースを紹介。デザインコンセプトから施工プロセスまで収録。",
      "thumbnailUrl": "https://www.orgiast.jp/images/cases/xyz-video-thumbnail.jpg",
      "contentUrl": "https://www.orgiast.jp/videos/xyz-booth-tour.mp4",
      "embedUrl": "https://www.youtube.com/embed/XXXXXXXXXXX",
      "uploadDate": "2026-12-01",
      "duration": "PT2M30S",
      "transcript": "この動画では株式会社XYZ様の東京ビッグサイト出展ブースをご紹介します。デザインコンセプトはテクノロジーの進化を空間で表現。中央に大型LEDビジョンを設置し、製品デモを効果的に行えるレイアウトを採用しました。施工はRe:ブースのモジュールシステムを活用し、3週間で完了。"
    }
  ]
}
</script>
```

---

## 6. Article（事例記事） — 各事例ページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Article",
  "headline": "[クライアント名] [展示会名] 出展ブース施工事例 | オージャスト",
  "description": "[クライアント名]様の[展示会名]出展ブース施工事例。ブース規模12小間(108㎡)、施工期間3週間、デザインコンセプトと施工のポイントを詳しく紹介。",
  "image": "https://www.orgiast.jp/images/cases/xyz-booth-overview.jpg",
  "datePublished": "2026-12-01",
  "dateModified": "2026-12-20",
  "author": {
    "@type": "Organization",
    "name": "株式会社オージャスト"
  },
  "publisher": {
    "@type": "Organization",
    "name": "株式会社オージャスト"
  },
  "mainEntityOfPage": {
    "@type": "WebPage",
    "@id": "https://www.orgiast.jp/cases/xyz-booth/"
  },
  "about": {
    "@type": "Thing",
    "name": "展示会ブース制作"
  }
}
</script>
```

---

## 7. BreadcrumbList（パンくず） — 全ページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  "itemListElement": [
    {
      "@type": "ListItem",
      "position": 1,
      "name": "ホーム",
      "item": "https://www.orgiast.jp/"
    },
    {
      "@type": "ListItem",
      "position": 2,
      "name": "施工事例",
      "item": "https://www.orgiast.jp/cases/"
    },
    {
      "@type": "ListItem",
      "position": 3,
      "name": "[クライアント名] [展示会名]",
      "item": "https://www.orgiast.jp/cases/xyz-booth/"
    }
  ]
}
</script>
```

---

## 8. WebSite（サイト基本情報） — トップページ

```html
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "WebSite",
  "name": "株式会社オージャスト",
  "alternateName": "Orgiast - 展示会ブース制作",
  "url": "https://www.orgiast.jp",
  "description": "展示会ブース制作の専門会社。企画・デザイン・施工・運営までワンストップ対応。最短2週間の短納期。",
  "inLanguage": "ja",
  "potentialAction": {
    "@type": "SearchAction",
    "target": {
      "@type": "EntryPoint",
      "urlTemplate": "https://www.orgiast.jp/search?q={search_term_string}"
    },
    "query-input": "required name=search_term_string"
  }
}
</script>
```

---

## 9. 実装優先順位

| 優先度 | 構造化データ | 対象ページ | 効果 |
|--------|------------|-----------|------|
| **P0** | Organization | 全ページ | 基本情報、必須 |
| **P0** | FAQPage | トップ・サービス・Re:ブース | AI検索でのFAQ表示、リッチリザルト |
| **P0** | BreadcrumbList | 全ページ | パンくず表示 |
| **P1** | Article | 全事例ページ | 記事リッチリザルト |
| **P1** | Product | Re:ブースLP | 商品情報表示 |
| **P1** | ImageGallery | 事例詳細 | 画像検索連携 |
| **P2** | LocalBusiness | トップ | 地域SEO |
| **P2** | VideoGallery | 事例詳細（動画あり） | 動画リッチリザルト |
| **P2** | HowTo | サービス・About | 制作フローのリッチ表示 |

---

## 10. 構造化データ検証

実装後は以下のツールで必ず検証する。

| ツール | URL | 確認項目 |
|--------|-----|---------|
| Google Rich Results Test | https://search.google.com/test/rich-results | 全構造化データの有効性 |
| Schema.org Validator | https://validator.schema.org/ | スキーマ構文の正確性 |
| Google Search Console | https://search.google.com/search-console | 実装後のエラー確認 |

---

*Organization・FAQPage・BreadcrumbList の3つをまず全ページに実装する。残りは優先度順に追加。*