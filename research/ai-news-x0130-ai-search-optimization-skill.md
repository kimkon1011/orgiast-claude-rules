# X-0130: オープンソースAI検索最適化スキル — 調査・選定レポート

**作成:** 2026-12-20 00:40 JST (自動セッション)
**対象サイト:** 株式会社オージャスト (https://www.orgiast.jp)
**目的:** 展示会ブース関連コンテンツのAI検索可視性を分析・最適化するオープンソーススキルの選定と導入計画

---

## 1. 要件整理（TODOより）

- Data for SEO API 経由のデータ取得
- cloro.com API 経由のAI可視性トラッキング
- CMS API 連携による修正機会の自動提示
- Google Search Console 連携
- Google Analytics 4 連携
- プロンプト研究・時間追跡
- 競合分析
- 引用分析
- センチメント分析
- インプレッションシェア追跡
- AIリファラルトラフィック確認
- サイトクローラー追跡
- Claude Code または Grok ボットで運用
- オージャストのサイトでホストし展示会ブース関連のAI検索可視性を分析

## 2. 調査結果：主要オープンソースツール

### 2.1 Elmo (elmohq/elmo) ⭐ 推奨
- **ライセンス:** MIT
- **スタック:** TypeScript
- **追跡対象AI:** ChatGPT, Claude, Perplexity, Gemini, Google AI Overviews, Copilot, Grok
- **主要機能:** 可視性トラッキング、シェアオブボイス、センチメント/ポジション分析、引用分析、クエリファンアウト、55ヶ国語対応、REST API + SDKs + MCPサーバー
- **デプロイ:** Docker Compose
- **URL:** https://github.com/elmohq/elmo
- **評価:** フルAI可視性ダッシュボードとして最も充実。MCP対応でClaude Codeからの操作可能。

### 2.2 Canonry (Canonry/canonry)
- **ライセンス:** MIT
- **スタック:** TypeScript
- **追跡対象AI:** ChatGPT, Gemini, Claude, Grok, Muse 等
- **主要機能:** 553 CLI コマンド、467 MCP ツール、566 REST API 操作、AI可視性、競合比較
- **デプロイ:** セルフホスト
- **URL:** https://github.com/Canonry/canonry
- **評価:** エージェント/CI/CD パイプライン向け。CLI主体の自動化に強い。

### 2.3 Ansvisor (ansvisor/ansvisor)
- **ライセンス:** MIT
- **スタック:** TypeScript
- **追跡対象AI:** ChatGPT, Gemini, Google AI Overviews
- **主要機能:** プロンプト追跡、競合比較、Action Center（優先アクション提示）、Content Agent（記事下書き・修正）、AI Traffic Analytics（収益計測）、MCPサーバー
- **デプロイ:** セルフホスト（`IS_CLOUD=false`）またはクラウド
- **URL:** https://github.com/ansvisor/ansvisor
- **評価:** トラッキング→アクション→収益計測までのエンドツーエンド。Content Agent機能が実用的。

### 2.4 SEOpen (SEOpen/seopen)
- **ライセンス:** AGPL-3.0
- **スタック:** TypeScript + Python
- **主要機能:** 順位トラッキング、サイト監査、キーワード/ドメイン調査、被リンク、Local SEO、AI可視性、Search Console + GA4同期、MCPサーバー
- **デプロイ:** Docker Compose（Node/Postgres）
- **URL:** https://github.com/SEOpen/seopen
- **評価:** 従来SEO + AI可視性の統合型。DataForSEOがデータバックボーン。費用上限設定可能。

### 2.5 AI Search (GEO/AEO) (anatolyterentyev/AI-search)
- **ライセンス:** 未指定（OSS）
- **スタック:** TypeScript
- **主要機能:** 質問発見→ChatGPT/Gemini/Copilot/Perplexity/Claudeでの可視性計測→AIクローラー監査→修正→公開
- **連携:** DataForSEO, GSC, GA4, Reddit/YouTube
- **評価:** フルループ型。要件に最も合致するがメンテナンス状況は要確認。

## 3. データAPI比較

### DataForSEO
- **課金:** 従量課金（1回数セント〜）
- **特徴:** SERP, AI Overviews, LLM mentions/volume, 被リンク, OnPage, コンテンツ分析
- **CLI:** dataforseo-cli (GitHub, MIT) — エージェントフレンドリーなTSV/JSON出力
- **エージェント:** dataforseo-agent (GitHub, MIT) — 自然言語→API、予算管理機能

### Cloro
- **課金:** 無料枠あり（500クレジット/月）、有料プラン
- **特徴:** APIファースト、マルチエンジン（ChatGPT, AI Overview, Gemini, Bing AI Mode, Meta AI）、AI可視性スコア
- **差別化:** ダッシュボードではなくAPI。自前のBIツールやウェアハウスと統合。
- **ユースケース:** Share-of-voiceダッシュボード、引用喪失アラート、GEOコンテンツ改善ループ

## 4. 推奨構成案

### 推奨: Elmo + DataForSEO（Claude Code/MCP連携）

**理由:**
1. MITライセンスで制限なし
2. MCPサーバー内蔵でClaude Codeから直接操作可能
3. 55ヶ国語対応で日本語クエリもカバー
4. センチメント・ポジション・引用分析を内蔵
5. Docker Composeで簡単デプロイ

**代替案（より軽量）:** Canonry + Cloro（CLI + APIファースト、無料枠あり）

### 実装ステップ（案）

| Phase | 内容 | 期間 |
|-------|------|------|
| 1 | Elmo を VPS またはローカルに Docker デプロイ | 1日 |
| 2 | DataForSEO アカウント作成・APIキー設定・Elmo連携 | 1日 |
| 3 | 展示会ブース関連クエリセット（30-50件）作成 | 1日 |
| 4 | ベースライン計測（AI可視性スコア・引用率） | 1日 |
| 5 | MCP経由でClaude Codeからの定期レポート設定 | 1日 |
| 6 | 週次レポート自動生成 | 0.5日 |
| 7 | 競合分析・ギャップ特定→改善提案ループ | 継続 |

### 関連する既存リソース
- `ai-visibility/x-0142-ai-search-visibility-evaluation.md` — Aleyda Solis フレームワークによる詳細評価済み
- `seo/` — GSC/GA4パイプライン、コンテンツパイプライン等の既存ツール
- X-0142 の P0アクション（Search Console生成AIレポート確認、robots.txt設定）は先に実施推奨

## 5. 次のアクション

1. [ ] 本レポートを基にkimと導入可否・優先順位を判断
2. [ ] Elmo の Docker デプロイを試行（codex-do委譲可）
3. [ ] DataForSEO アカウント開設（要クレジットカード → kim判断）
4. [ ] Cloro 無料枠でのプロトタイプも併行検討
5. [ ] X-0142 の P0アクション（robots.txt + GSC確認）を先行実施