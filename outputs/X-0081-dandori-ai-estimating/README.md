# X-0081（別内容）出力ディレクトリ解説

AIニュース提案 X-0081「Dandori AI — 展示会ブース施工に特化したAI見積エージェント」の提案書。2026-12-09 の自動セッションで作成。

next-session 題名「検索結果: AI exhibition booth event production sales estimating workfl」に対応。参照元: https://corp.xincere.jp/products/dandori-ai

既存の同番号文書 `docs/ai-news-x0081-agent-unit-test-implementation.md`（AIエージェント機能単位実装＋テスト）とは別内容のため、衝突回避のファイル名で併存（上書きなし）。

## 提案の核

株式会社シンシア（Xincere）が2026年8月正式リリースした展示会ブース施工特化AI見積エージェント「Dandori AI」の全容を調査。非規格図面からの自動積算・自社単価学習・協力会社見積集約を特許技術2件で実現し、小田急エージェンシーでのPoC実績とISO/IEC 27001認証を有する。

オージャストの現行 `orgiast-mitsumori` フローと補完関係にあり、無料トライアルでの検証が可能。見積作成時間の50〜70%削減が推定されるが、導入判断は社外サービスへの委託にあたるためkim判断が必要。

## 成果物

| ファイル | 内容 |
|---------|------|
| `research/ai-news-x0081-dandori-ai-estimating.md` | ../../docs/ai-news-x0081-dandori-ai-estimating.md (本体: 製品概要・競合分析・応用分析・リスク・推奨) |
| `pr-body.md` | PR説明文 |

## 関連X提案

- X-0087: 展示会ブース営業・見積・施工計画AIワークフロー（自社内製、補完関係）
- X-0106: ファネルAi × Charmap展示会見積ワークフロー（CRM統合型、異レイヤー）

## 安全境界

- 文書のみ。本番変更・外部送信・承認待ち成果物の新規作成なし
- 秘匿値・顧客PIIなし
- アプリからの Claude API 新規利用は提案しない（他AI既定・ONBOARDING §2.8.0）
- 外部企業への問い合わせ・申し込み代行は行わない
- 既存 `ai-news-x0081-agent-unit-test-implementation.md` は未改変
