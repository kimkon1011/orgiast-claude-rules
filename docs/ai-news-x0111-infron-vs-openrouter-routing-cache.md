# X-0111: Infron vs OpenRouter ルーティングキャッシュコスト比較 — Kimi K3 による実測A/Bテスト

> 2026-12-08 調査。自動セッションによる分析。
> 出典: Infron AI Prompt Cache Bench — kimi-k3 / infron-vs-openrouter / 4×50 stream TTFT reasoning length-tiers (2026-07-28)

## 概要

llm-fan-out 系のサブ代理店（ルーター）には複数の選択肢がある。Infron AI は **Fireworks ベース**の OpenRouter に対し、**自社 infron/us エンドポイント一択**のルーティング戦略を取る。両プラットフォームで `moonshotai/kimi-k3` を同一条件（4種のルーティングモード × 4グループ × 50ラウンド = 200ペア/モード）で比較した厳密な A/B テストの結果を報告する。

| 指標 | 勝者サマリ |
|------|-----------|
| **コスト** | **Infron 4/4 モード勝利**（0.39〜0.46倍のコスト） |
| **キャッシュヒット率** | **Infron 4/4 勝利**（+2.6〜+9.7pp） |
| **TTFT（最初のトークンまでの時間）** | **Infron 3/4 勝利**（-13〜-40%） |
| **スループット** | **OpenRouter 2/4 勝利**（Throughput First / TTFT First） |
| **E2E レイテンシ** | **Infron 2/4 勝利（Price First / Latency First）** |

## 発見

### 1. コスト比較（Infron 圧勝）

| ルーティングモード | Infron | OpenRouter | 比率 (Infron/OpenRouter) |
|---|--------|------------|--------------------------|
| Throughput First | $3.69 | $8.71 | **0.42×** |
| Price First | $2.00 | $5.16 | **0.39×** |
| Latency First | $2.00 | $4.38 | **0.46×** |
| TTFT First | $2.00 | $4.90 | **0.41×** |

すべてのモードで Infron が **2.4〜2.6倍安い**。この一貫性は、Infron の **自社エンドポイントでの固定ルーティング**（provider stick 前提）が、OpenRouter のマルチプロバイダー分散（Fireworks 89.5〜100% + DigitalOcean / Moonshot AI / Together）よりも低コストであることを示す。

### 2. キャッシュヒット率

#### 全体比較

| モード | Infron | OpenRouter | 差 |
|--------|--------|------------|-----|
| Throughput First | 90.67% | 86.70% | +3.97pp |
| Price First | 87.27% | 84.68% | +2.59pp |
| Latency First | 90.49% | 81.11% | +9.38pp |
| TTFT First | 90.73% | 81.00% | +9.73pp |

#### コンテキスト長別（Latency First モード）

| 長さ | Infron | OpenRouter |
|------|--------|------------|
| ショート (~1,500 tokens) | ~54% | ~54% （ほぼ互角） |
| **ミディアム (~8,000 tokens)** | **99.43%** | **68.61%** |
| ロング (~32,000 tokens) | 96.46% | 96.84% |

**ミディアムレンジでの 30pp 超の差が全体のキャッシュパフォーマンスを決めている。** この大きさのプロンプトでは、Infron のプロバイダ固定ルーティングが prefix をキャッシュドメイン内に留め、OpenRouter の Fireworks + 他社分散ルーティングでは prefix が分散してキャッシュが効かない。

### 3. TTFT（ストリーミング最初のトークン時間）

| モード | Infron (ms) | OpenRouter (ms) | 差 |
|--------|-------------|-----------------|----|
| Price First | **3,664** | 5,861 | **-37%** |
| Latency First | **3,448** | 5,449 | **-37%** |
| TTFT First | **4,439** | 5,107 | **-13%** |
| Throughput First | 12,485 | **9,378** | OpenRouter 勝ち |

Throughput First モードでは OpenRouter（Fireworks）が上回ったが、実用的なリアルタイム用途（Price / Latency / TTFT First）では Infron が **13〜40% の TTFT 短縮**を達成。テールレイテンシ（P95/P99）でも差は顕著で、OpenRouter の P99 が 26〜33 秒に跳ねるのに対し、Infron は **7〜8 秒**に収まった。

### 4. Reasoning トークン

Infron がわずかに少ない reasoning トークン数（~15,500 vs ~16,000 tokens）を記録。プラットフォーム既定値のままの差であり、ルーティング方針の差というより、バックエンドモデル設定の違いが現れた可能性が高い。

### 5. プロバイダールーティングの実態

| プラットフォーム | 主なルーティング先 | 割合 |
|-----------------|-------------------|------|
| **Infron** | `infron/us` | 95.5〜100% |
| **OpenRouter** | Fireworks | 89.5〜100% |
|  | DigitalOcean / Moonshot AI / Together | 少数 |

Infron の「単一プロバイダ固定」戦略に対し、OpenRouter の「マルチプロバイダ最適化」戦略は Throughput First モードで優位を発揮したが、コスト・キャッシュ・TTFT では劣った。

## オージャストへの示唆

| 観点 | 示唆 |
|------|------|
| **現在のルーター選定** | 現行構成（OpenRouter経由DeepSeek/Gemini/Grok）は X-0056（Praxis ルーティング導入）で部分的に最適化済み。X-0111 は **Infron という選択肢**の存在を初めて定量的に示した。コスト重視なら Infron が優位 |
| **利用シーン別の選択** | コスト重視（高頻度テンプレート / RAG prefix / エージェントツール）→ Infron。スループット重視（バッチ処理 / 一括推論）→ OpenRouter Fireworks。リアルタイム対話型（チャット / IDE アシスタント）→ Infron |
| **ミディアムコンテキストの最適化** | オージャストの実運用では **8K tokens 前後**のプロンプトが頻出（RAG + システムプロンプト + 履歴）。この領域で Infron が **99% 超のキャッシュヒット**を達成している点は、自社運用のコスト最適化に直接反映可能 |
| **ルーターの多様性維持** | 単一ルーターに依存せず、OpenRouter（スループット）/ Infron（コスト+TTFT）/ Praxis（設定自由度）の **3 ルーター併用**が現実的。X-0056（Praxis 導入）と X-0111（Infron 比較）は補完関係にある |
| **キャッシュアフィニティの設計** | Infron と OpenRouter の差の本質は「プロバイダ固定 vs 分散」の違い。自社のルーティング設計でも、**キャッシュアフィニティを重視する経路**と**スループット最適化の経路**を明確に分離する設計が示唆される |

### 関連ナレッジ

| ナレッジ | 関係 |
|----------|------|
| X-0056 (Praxis routing + cache, 40-70%削減) | ルーター導入の実績。X-0111 は別ルーター（Infron）の定量データを追加 |
| X-0057 (セマンティックキャッシュルーティング) | キャッシュ効率化の上位概念。X-0111 は下位レイヤー（プロバイダ選択）の実測 |
| X-0066 (プロンプトキャッシュ + エージェントループ) | 単一モデルループのキャッシュ効率。X-0111 はルーティング単位の比較 |
| X-0103 (LiteLLM Auto Router × プロンプトキャッシュ) | ルーター導入がキャッシュを壊さない理論的裏付け。X-0111 はどのルーターが有利かの実測データを追加 |

## 実行手順

1. **Infron トライアル**: OpenRouter 経由の kimi-k3 の一部を Infron 経由に切り替え、実コスト差を検証
2. **ルーター選定基準の確立**: コスト = Infron / スループット = OpenRouter / カスタム = Praxis の3軸選択基準を文書化
3. **ミディアムコンテキストの最適化**: 8K tokens 前後のプロンプトで Infron のキャッシュヒット率を実測
4. **キャッシュアフィニティ経路の設計**: プロバイダ固定 vs 分散の使い分けをルーティング設計に反映

## 残TODO

- [ ] Infron のトライアルアカウント作成と kimi-k3 の実コスト検証
- [ ] OpenRouter の Throughput First と Infron の Price/Latency First の切り替え基準の確立
- [ ] オージャストの実プロンプト（RAG + システムプロンプト + 履歴）のトークン長分布の測定
- [ ] 3ルーター併用時のコスト最適化シミュレーション

## 参考

- [Infron AI Prompt Cache Bench](https://infron.ai/blog/prompt-cache-bench)
- [X-0056: Praxis ルーティング導入](../outputs/X-0056/pr-body.md)
- [X-0066: プロンプトキャッシュ + エージェントループ](../outputs/X-0066/research/ai-news-x0066-prompt-cache-agent-loop.md)
- [X-0103: LiteLLM Auto Router × プロンプトキャッシュ](../outputs/X-0103/research/ai-news-x0103-litellm-router-prompt-cache.md)
