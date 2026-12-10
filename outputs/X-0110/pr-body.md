# AIニュース提案 X-0110: Google少クリックでもAI引用を測る

## 概要

AIニュース提案 [X-0110] を追加。Supabase の実測データ（AI最適化ページのGoogle訪問は月4、ChatGPTでは17回答中13回1位）を起点に、Googleトラフィックが薄くてもAI検索（ChatGPT/Perplexity）で引用されるページを測定するAEO（Answer Engine Optimization）の枠組みを設計。treg の reverse-engineer SEO 手法を展示会ブース業界に特化して適用し、オージャストと競合のAEO引用状況を比較する方法論を文書化。

## 主な内容

1. Supabase 事例：Google 4訪問 vs ChatGPT 13/17回1位の乖離
2. AEO測定方法論：ChatGPT/Perplexityへの問い合わせによる引用スキャン手法
3. Reverse-engineer SEOの応用：ドメイン分析×AI引用×被リンクのクロス集計
4. オージャスト適用：6クエリ×自社＋競合3社のAEO引用マトリックス設計
5. 改善候補特定ルール：Google薄い・AI薄い → 追記候補。「展示会ブース 費用」「ブースデザイン 事例」で引用ゼロが最優先

## 既存ナレッジとの差別化

- X-0105 (週次GSC・4クリック) → GSC内のクリック最適化。本提案はGSCでは測れないAI引用を独立指標化
- X-0107 (GSC×Claude Code SEO改善ループ) → SEO自動化。本提案はAEO（AI回答最適化）という新しい次元を導入

## 制約

- 数値の外挿や新規API導入を行わない
- GSC実測値＋ChatGPT/Perplexity各10回以上の試行平均のみを用いる
- 改善候補はページ単位で判断（クエリ単位で一般化しない）

🤖 Generated with [Claude Code](https://claude.com/claude-code)
