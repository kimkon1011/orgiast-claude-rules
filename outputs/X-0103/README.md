# X-0103 出力ディレクトリ解説

AIニュース提案 X-0103「Google Search Console 生成AIクエリグループでSEOの穴を洗い出す」の提案書。2026-12-08 自動セッションで作成。

## 提案の核

GSC Insightsの「生成AI」機能カードを活用し、AI Overviewsでの自社引用率（インプレッションシェア）が低いAIクエリグループを洗い出す方法を解説。展示会ブース制作サイト（orgiast.jp）を題材に、事業近接グループでシェア0〜20%の特定から施工検証ページの優先改善までをカバー。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0103-ai-query-group-gap-analysis.md` | 提案全文（GSC Insights仕様、実践手順、オージャスト適用計画） |
| `pr-body.md` | PR説明文 |

## ブロッカー（本提案の制約）

- GSC InsightsのAI Overviewsデータは2026年12月現在 API 未対応（UIのみ人手で確認可能）
- Search Console API の SA鍵がこのPCに存在しない（export-search-console.mjs が動作せず）

## 参考リンク

- Google Search Console ヘルプ: Insights
- Google AI Overviews ドキュメント
