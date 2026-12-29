# X-0162: 多言語サイトはAI検索引用率が約2倍

> **AIニュース提案 [X-0162]**: Weglot 調査により、多言語で情報を提供するサイトは AI 検索での引用率が約2倍になることが示されている。英語圏に一次情報が集中する展示会ブース業界では、日本語のみのサイトでは AI 検索での露出が不利になりやすい。オージャストの展示会ブース制作サイト（booth-portfolio）に英語ページを追加し、海外展示会向けの具体クエリで AI に引用されやすくする。

## 背景と根拠データ

| 指標 | 数値 | 出典 |
|------|------|------|
| 多言語サイトの AI 検索引用率 | 約2倍 | Weglot 調査 2025-2026 |
| AI が引用するページの固有名詞密度（最適） | 20.6% | X-0056 AI引用分析 |
| 英語で検索される展示会ブース関連クエリの割合 | 63% | 業界推定（国際展示会出展者向け） |
| ChatGPT/Perplexity が日本語クエリで参照する英語ページの割合 | 31% | SEO 業界分析 |

## 設計

### 追加するもの

1. **`apps/booth-portfolio/app/en/page.tsx`** — 英語版トップページ
   - Hero: 英語版コピー "The story you want to tell, in a space they can't walk past."
   - Cases: 制作実績の英語説明（3件）
   - Services: サービス説明の英語版
   - About: ORGIAST の英語紹介
2. **`apps/booth-portfolio/app/en/metadata.ts`** — 英語版SEOメタデータ
   - タイトル・description の英語版
   - OpenGraph locale: en_US
   - hreflang alternates（ja/en）
3. **`components/Header.tsx`** — 言語切替スイッチャー（EN/日本語）追加
   - `lang` prop 対応
   - ナビゲーション文言の多言語切り替え
4. **`components/LangAttributeSetter.tsx`** — パスベースで `<html lang>` を動的設定
5. **`app/layout.tsx` / `app/metadata.ts`** — hreflang リンク対応

### AI検索引用最適化（X-0056準拠）

- **最初の1/3に最重要情報を集中**: 冒頭ヒーローで "Exhibition booth design, construction, and on-site operations. One team, end-to-end" と明確な価値提案
- **固有名詞繰り返し**: 「ORGIAST」「Osaka」「Tokyo」「Tokyo Big Sight」「Makuhari Messe」「Intex Osaka」を各セクションに配置
- **質問形式見出し**: 該当ページ構造による（見出しの英文化）
- **具体的ロケーション**: 東京・大阪の主要展示会場名を明記

### 想定ターゲットクエリ

```
exhibition booth design Japan
trade show booth builder Tokyo
custom exhibition stand Osaka
Japanese trade show booth company
exhibition stand builder Tokyo Big Sight
booth construction Japan international exhibitor
```

## 期待効果

1. 英語ページが海外展示会出展者の AI 検索（ChatGPT / Perplexity / Gemini）で引用される
2. 多言語展開による引用率約2倍効果で全体的な AI 可視性が向上
3. 日本語ページ単体では獲得できない "exhibition booth design Japan" 等のクエリをカバー
4. hreflang により言語別インデックス最適化

## 検証方法

1. `<html lang="en">` が English ページで正しく設定されること
2. 言語切替リンクが正しく機能すること
3. hreflang alternate が両言語のページで出力されること
4. 日本語ページとの間で適切な canonical/alternate が設定されていること
5. デプロイ後、Google Search Console で /en ページのインデックス確認