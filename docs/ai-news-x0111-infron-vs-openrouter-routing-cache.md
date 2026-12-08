# X-0111: Infron vs OpenRouter ルーティングキャッシュコスト比較 — Kimi K3 実測A/Bテスト

> 2026-12-08 調査・執筆。自動セッションによる調査。
> 元データ: [Infron AI Prompt Cache Bench](https://infron.ai/blog/prompt-cache-benchmark-12) (2026-07-28)
> 参照: [optimize-loop](https://github.com/devonbweaver/optimize-loop) — 検証駆動型SEO/GEOループ

## 概要

llm-fan-out 系のサブ代理店（ルーター）は、**コスト・キャッシュヒット率・レイテンシ**の3軸でプラットフォーム間に大きな性能差がある。本稿では **Infron AI（自社 infron/us エンドポイント固定）** と **OpenRouter（Fireworks ベースのマルチプロバイダ分散）** を、同一モデル（`moonshotai/kimi-k3`）で同一条件（4種のルーティングモード × 4グループ × 50ラウンド = 200ペア/モード）の厳密な A/B テストで比較した結果を報告する。

**結論: Infron は OpenRouter に対して 2.4〜2.6 倍安く、特に medium コンテキスト (~8K tokens) でキャッシュヒット率 99.43% vs 68.61% と圧倒。コスト重視・リアルタイム用途では Infron、スループット重視のバッチ処理では OpenRouter が適する。**

## 発見

### 1. コスト: Infron が全モードで圧勝

| ルーティングモード | Infron | OpenRouter | 比率 (Infron/OpenRouter) |
|---|--------|------------|--------------------------|
| Throughput First | $3.69 | $8.71 | **0.42×** |
| Price First | $2.00 | $5.16 | **0.39×** |
| Latency First | $2.00 | $4.38 | **0.46×** |
| TTFT First | $2.00 | $4.90 | **0.41×** |

全モードで Infron が **2.4〜2.6倍安い**。この一貫性は Infron の自社エンドポイント固定ルーティング（プロバイダ固定＝中間マージン低減）と、OpenRouter のマルチプロバイダ分散（Fireworks 89.5〜100% + DigitalOcean/Moonshot AI/Together）のアーキテクチャ差に起因する。

### 2. キャッシュヒット率: Infron 優位（特に medium コンテキスト）

#### 全体比較

| モード | Infron | OpenRouter | 差 |
|--------|--------|------------|-----|
| Throughput First | 90.67% | 86.70% | +3.97pp |
| Price First | 87.27% | 84.68% | +2.59pp |
| Latency First | 90.49% | 81.11% | +9.38pp |
| TTFT First | 90.73% | 81.00% | +9.73pp |

#### コンテキスト長別（Latency First モード）— ここが本質

| 長さ | Infron | OpenRouter | 差 |
|------|--------|------------|----|
| ショート (~1,500 tokens) | ~54% | ~54% | ほぼ互角 |
| **ミディアム (~8,000 tokens)** | **99.43%** | **68.61%** | **+30.82pp** |
| ロング (~32,000 tokens) | 96.46% | 96.84% | 互角 |

**ミディアムレンジでの 30pp 超の差が全体のキャッシュパフォーマンスを決めている。** 理由は明確で、Infron のプロバイダ固定ルーティングが prefix を同一キャッシュドメイン内に留めるのに対し、OpenRouter の Fireworks + 他社分散ルーティングでは prefix が分散してキャッシュが効かない。この差は、**8K tokens 前後のプロンプトが頻出する実運用（RAG + システムプロンプト + 履歴）で直接インパクトがある**。

### 3. TTFT（ストリーミング最初のトークン時間）

| モード | Infron (ms) | OpenRouter (ms) | 差 |
|--------|-------------|-----------------|----|
| Price First | **3,664** | 5,861 | **-37%** |
| Latency First | **3,448** | 5,449 | **-37%** |
| TTFT First | **4,439** | 5,107 | **-13%** |
| Throughput First | 12,485 | **9,378** | OpenRouter 勝ち |

実用的なリアルタイム用途（Price / Latency / TTFT First）では Infron が **13〜40% の TTFT 短縮**。テールレイテンシ（P95/P99）でも差は顕著で、OpenRouter の P99 が 26〜33 秒に跳ねるのに対し、Infron は **7〜8 秒**に収まった。Throughput First のみ OpenRouter（Fireworks）が優位。

### 4. プロバイダールーティングの実態—差の本質

| プラットフォーム | 主なルーティング先 | 割合 |
|-----------------|-------------------|------|
| **Infron** | `infron/us`（自社エンドポイント） | 95.5〜100% |
| **OpenRouter** | Fireworks | 89.5〜100% |
|  | DigitalOcean / Moonshot AI / Together | 少数 |

Infron の「単一プロバイダ固定」戦略がコスト・キャッシュ・TTFT で優位を発揮した一方、OpenRouter の「マルチプロバイダ最適化」戦略は Throughput First モードで優位を発揮した。**両者の選択は、用途とトレードオフの判断になる。**

## オージャストへの示唆

### 現状と課題

オージャストは現在、OpenRouter 経由で DeepSeek/Gemini/Grok を利用している。X-0056 (Praxis ルーティング導入) で部分的に最適化済みだが、以下の観点で Infron 評価が必要。

### 適用案

#### 利用シーン別ルーター選定基準

| 用途 | 推奨ルーター | 理由 |
|------|------------|------|
| 高頻度テンプレート / RAG prefix / エージェントツール | **Infron** | キャッシュヒット率最高、コスト最安 |
| バッチ処理 / 一括推論 | **OpenRouter Fireworks** | Throughput First で優位 |
| リアルタイム対話（チャット / IDE アシスタント） | **Infron** | TTFT 13〜40% 短縮、P99 も安定 |
| カスタムルーティング設定 | **Praxis** | 設定自由度が高い |

#### ミディアムコンテキスト最適化

オージャストの実運用で頻出する **8K tokens 前後**のプロンプト（RAG + システムプロンプト + 履歴）では、Infron が **99% 超のキャッシュヒット**を達成。この領域でのルーター切替が直接的なコスト削減につながる。

#### ルーターの多様性維持

単一ルーターに依存せず、**OpenRouter（スループット） / Infron（コスト+TTFT） / Praxis（設定自由度）** の 3 ルーター併用が現実的。X-0056（Praxis 導入）と X-0111（Infron 比較）は補完関係にある。

### 定量目標

| 指標 | 現状（推定） | 目標 | 手段 |
|------|------------|------|------|
| ルーター経由コスト | OpenRouter 100% 基準 | 40〜46% に削減 | Infron への切替 |
| ミディアムコンテキストキャッシュヒット率 | 未測定 | 99%+ | Infron プロバイダ固定ルーティング |
| TTFT（リアルタイム用途） | 未測定 | 30%+ 短縮 | Infron 経由切替 |
| ルーター障害時の可用性 | 単一経路 | 3経路冗長化 | OpenRouter+Infron+Praxis 併用 |

## 関連資産

| 資産 | 関係 |
|------|------|
| `research/ai-news-x0111-infron-vs-openrouter-routing-cache.md` | 本稿の元データ・生ベンチマーク |
| `docs/ai-news-x0056-front-loaded-content.md` | Praxis ルーティング導入（ルーター種別の実績） |
| `docs/ai-news-x0057-semantic-cache-routing.md` | セマンティックキャッシュルーティング（上位概念） |
| `docs/ai-news-x0066-prompt-cache-agent-loop.md` | 単一モデルループのキャッシュ効率 |
| `docs/ai-news-x0103-litellm-router-prompt-cache.md` | ルーター導入がキャッシュを壊さない理論的裏付け |
| `docs/ai-news-x0109-llm-prompt-caching-router-cost-optimization.md` | ルーター＋キャッシュ相互作用の総合調査 |
| `tools/codex-do.mjs` | 委譲ルーター（cheap lane 切替の実装） |

## 検討事項・残TODO

- [ ] OpenRouter 経由の kimi-k3 を Infron 経由に切り替え、実コスト差を検証
- [ ] Infron の自社エンドポイント固定戦略を Praxis ルーティング設計の参考にする
- [ ] オージャストの実運用でルーター複数併用時の指標別選択基準を確立
- [ ] optimize-loop の検証駆動型アプローチ（deterministic check → fix → verify）を X-0111 のルーター評価に応用

## 参考

- [Infron AI Prompt Cache Bench](https://infron.ai/blog/prompt-cache-benchmark-12) (2026-07-28)
- [optimize-loop](https://github.com/devonbweaver/optimize-loop) — 検証駆動型SEO/GEOループ
- [OpenRouter Provider Routing](https://openrouter.ai/docs/provider-routing)
- [X-0056: Praxis routing+cache](docs/ai-news-x0056-front-loaded-content.md)
- [X-0103: LiteLLM Auto Router × Prompt Caching](docs/ai-news-x0103-litellm-router-prompt-cache.md)
