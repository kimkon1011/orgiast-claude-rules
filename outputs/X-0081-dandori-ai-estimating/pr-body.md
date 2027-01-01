## Summary

- AIニュース提案 X-0081（next-session 題名「検索結果: AI exhibition booth event production sales estimating workfl」）を、株式会社シンシア製品「Dandori AI」の調査に基づき文書化
- 既存の同番号文書 `docs/ai-news-x0081-agent-unit-test-implementation.md`（AIエージェント機能単位実装＋テスト）とは別内容のため、衝突回避のファイル名で併存（上書きなし）
- 非規格図面からの自動積算・自社単価学習・協力会社見積集約の3機能をコアとする展示会ブース施工特化AI見積エージェント
- 小田急エージェンシーPoC・特許2件・ISO/IEC 27001認証の実績
- オージャスト現行 `orgiast-mitsumori` フローとの比較・補完分析と推奨シナリオ

## 追加ファイル

- `docs/ai-news-x0081-dandori-ai-estimating.md`
- `outputs/X-0081-dandori-ai-estimating/README.md`
- `outputs/X-0081-dandori-ai-estimating/pr-body.md`

## 安全境界

- 文書のみ。本番変更・外部送信・承認待ち成果物の新規作成なし
- 秘匿値・顧客PIIなし
- アプリからの Claude API 新規利用は提案しない（他AI既定・ONBOARDING §2.8.0）
- 外部企業への問い合わせ・申し込み代行は行わない
- 既存 `ai-news-x0081-agent-unit-test-implementation.md` は未改変

## Test plan

- [ ] 新規3ファイルが存在し、既存 X-0081 エージェント機能単位実装文書が残っている
- [ ] 本文に出典URL・観測日 2026-12-09・番号衝突注記がある
- [ ] mermaid ワークフロー図を含む
- [ ] 競合分析表を含む
- [ ] 実在しないAPIパスの捏造が無い
