# アクション：今日から始める手順

## フェーズ0（今週）：現状把握

- [ ] GA4 / GSC で現在の流入状況を確認
- [ ] 主要キーワードの順位を記録
- [ ] AI検索（ChatGPT Search・Perplexity）で自社サイトが表示されるか確認
- [ ] Core Web Vitals を測定

**ツール**: GA4 / Google Search Console / PageSpeed Insights / ChatGPT Search

## フェーズ1（1週目）：キーワード調査の自動化

- [ ] シードキーワードを10個リストアップ
- [ ] AIツール（GPT/Claude）で関連キーワードを100個生成
- [ ] 3条件フィルタ（商標系・おすすめ系・お悩み系）で絞り込み
- [ ] DataForSEO / Google Keyword Planner でボリューム確認

**ツール**: GPT / Claude / DataForSEO API / Google Keyword Planner
**参考**: X-0192（GPT+DataForSEOキーワード選定自動化）

## フェーズ2（2〜3週目）：コンテンツ作成の効率化

- [ ] 優先キーワードのコンテンツ構成をAI生成
- [ ] 各セクションのドラフトをAI作成
- [ ] 人間が校正・事実確認
- [ ] 内部リンクをAI提案で最適化

**ツール**: Claude / GPT / 内部リンクチェッカー
**参考**: X-0226（売れるキーワード3条件選定）

## フェーズ3（4週目）：LLMO対策

- [ ] 構造化データ（JSON-LD）の実装確認
- [ ] llms.txt の作成・最適化
- [ ] FAQ形式のコンテンツ追加
- [ ] AI検索での表示確認

**ツール**: Schema.org Validator / Google Rich Results Test / ChatGPT Search
**参考**: X-0215（LLMOで独自体験を書き商品へ誘導）

## フェーズ4（5〜6週目）：UI改善と自動テスト

- [ ] GA4データから離脱率の高いページを特定
- [ ] AIが改善案を生成
- [ ] A/Bテストで効果検証
- [ ] CI/CDパイプラインにSEOテストを組み込み

**ツール**: GA4 / GitHub Actions / PageSpeed Insights / Lighthouse CI

## 効果測定の指標

| 指標 | 測定頻度 | 目標（3ヶ月） |
|------|---------|--------------|
| オーガニック流入数 | 週次 | +30% |
| AI検索表示回数 | 週次 | +50% |
| CVR | 週次 | +15% |
| Core Web Vitals合格率 | デプロイ時 | 100% |
| 記事作成時間 | 月次 | 1/4に削減 |

## 次のステップ

各フェーズの詳細な実装手順は、関連するAIニュース提案（X-0192 / X-0226 / X-0215 / X-0186）を参照。