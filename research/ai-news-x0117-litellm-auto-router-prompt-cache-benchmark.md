# AIニュース提案 [X-0117]: LiteLLM Auto Router × Prompt Caching — 実測ベンチマーク詳細と再現性検証

**LiteLLM が公開した Auto Router + Prompt Caching の実測ベンチマーク結果の詳細。Router でモデルを切り替えてもキャッシュが壊れず、Caching 単体より 37〜69% 安い。背景キャッシュウォーマーは効果が限定的（±2%）。独自の Auto-Router Benchmarks タブで自社トラフィックの測定が可能に。**

観測日: 2026-12-09
出典: [LiteLLM Blog - Prompt Caching Works with Auto Router](https://docs.litellm.ai/blog/auto-router-prompt-caching-benchmark.md) (2026-07-31)

---

## 1. 概要

LiteLLM チーム（Tin Lo）が公開したベンチマークは、**Auto Router + Prompt Caching の組み合わせが Caching 単体より安い**ことを5データセットで実証した。���来の直感「ルーターでモデルを切り替えるとキャッシュが無駄になる」を覆す結果。

| 評価セット | サンプル数 | Router＋Caching vs Caching単体 |
|-----------|-----------|-------------------------------|
| WildChat-1M (汎用チャット) | 30,769 マルチターン会話 | **68.7% 安い** |
| DevGPT (開発者チャット) | 1,011 会話 | **46% 安い** |
| 実エージェントトレース (プロバイダキャッシュ会計) | 95 セッション / 8,174 API calls | **37.4% 安い** |
| TwinRouterBench (静的トラック) | 81 マルチステップ | **44〜50% 安い** |

### 1.1 本稿の位置づけ

既存の類似提案との違い:

| 提案 | 焦点 | X-0117 との差別化 |
|------|------|------------------|
| X-0103 (research) | LiteLLM Auto Router × プロンプトキャッシュの共存可否 | X-0117 はベンチマークの**測定手法・キャッシュウォーマー評価・プロバイダ別キャッシュ動作**を詳細に掘り下げ |
| X-0109 (docs) | キャッシュとルーティングの相互作用＋学術研究統合 | X-0117 は**LiteLLM 単一ブログの完全再現＋オージャスト環境での再現性検証**に特化 |

---

## 2. 測定手法の詳細

### 2.1 ルーター構成

```
モデルグループ: 1グループ, 4階層
  SIMPLE    → claude-haiku-4-5
  MEDIUM    → claude-sonnet-5
  COMPLEX   → claude-opus-5
  REASONING → claude-opus-5
```

ベースライン: **すべてのリクエストを1つのフロンティアモデルに固定 + キャッシュ有効**（最も強い現実的ベースライン。コールドプライスでのストローマンではない）

### 2.2 キャッシュ測定方法

- プロバイダの `usage.cache_read_input_tokens` と `cache_creation_input_tokens` を実ゲートウェイ支出ログとエージェントトレースから読み取り
- 残りの3データセットはモデル化
- ターン分類: セッション×モデルで区切り、各ターンを「同一モデル継続」「初めて階層訪問」「既使用モデルに復帰」に分類

### 2.3 キャッシュ温存率の実測

**4,684 回のリアル switch-back**（モデルA→B→A）からのデータ:

| プロバイダキャッシュ状態 | キャッシュ温存率 |
|------------------------|-----------------|
| 5分 TTL 内 | **97.4%** |
| 1時間 TTL 内 | **99.3%** |
| TTL 超過（スイッチで損した可能性があるもののみ） | **2.6% / 0.7%** |

→ **99.3% の確率で、戻ったときキャッシュは温かい。** スイッチ＝エビクションではない。

---

## 3. 背景キャッシュウォーマーの評価

### 3.1 ウォーマーの設計

ルーターの切替で本当にキャッシュが無駄になるなら、セッションのプレフィックスをバックグラウンドで定期的に再送するウォーマーが解決策になる。LiteLLM は測定を先に構築した。

### 3.2 結果: ウォーマーは ±2% の効果しかない

| トラフィック | 典型的プレフィックス長 | ウォーマーによる総コスト変化 |
|-------------|----------------------|---------------------------|
| 汎用チャット | ~1,700 tokens | **0.10% 高くなる** |
| エージェントトレース（数時間間隔） | 大規模 | **0.63% 高くなる** |
| LiteLLM ゲートウェイ（エージェント系） | ~190,000 tokens | **0.9% 安くなる** |

**ウォーマーで防止できるキャッシュミスは全体の 4% だけ。** 残りはキャッシュが生きているか、モデルが長時間アイドルでウォーム維持コストのほうが高い。

### 3.3 教訓

- ウォーマーは **大規模プレフィックス＋長時間セッションの狭い最適化**（±2%）
- ルーター導入の前にウォーマーを心配する必要はない
- ウォーマー実装の複雑さに対してリターンが見合わない

---

## 4. 新機能: Auto-Router Benchmarks タブ

LiteLLM の Auto-Router Benchmarks タブで、自社トラフィックのプロンプトキャッシュ動作が測定可能に:

```
GET /auto_router/benchmarks?start_date=2026-07-01&end_date=2026-07-31
```

測定項目:
- **Hit rate**: 継続ターン / 初回訪問 / 復帰 の内訳別
- **Expired-miss share**: TTL 超過によるミスのみを抽出
- **Savable by warming**: ウォーマーで防止可能なミスの割合
- **Warming cost and net estimate**: ドル建てコスト見積
- **Coverage**: レスポンスログオフによる低ヒット率の誤認防止

各レスポンスは `x-litellm-model-name` と `x-litellm-response-cost` ヘッダーを返し、プロバイダのキャッシュトークンカウントが支出ログに記録される。

---

## 5. オージャストへの示唆

### 5.1 既存インフラへの影響

| 観点 | 評価 |
|------|------|
| **codex-do のレーン切替** | 監督（Claude）→ 安いレーン（DeepSeek/Qwen）に切り替えても、Claude のキャッシュは破棄されない。既存設計に変更不要 |
| **再現性問題** | X-0109 で指摘した「Same Request, Different Answer」問題（キャッシュ非決定性）は LiteLLM のベンチマーク範囲外。別途評価が必要 |
| **ウォーマー導入** | オージャストのトラフィックパターン（典型的な委譲プレフィックス長）で測定するまでは、ウォーマー導入は時期尚早 |

### 5.2 活用可能性

| ユースケース | 優先度 | 理由 |
|------------|--------|------|
| LiteLLM Gateway 導入時のキャッシュ懸念払拭 | **高** | 実測データがあるため、懸念事項リストから「キャッシュ破棄リスク」を外せる |
| 自社トラフィックでのキャッシュヒット率測定 | **中** | Auto-Router Benchmarks タブで可能。測定後に導入判断 |
| 全 Claude ファミリー内ルーティング（Haiku→Sonnet→Opus） | **中** | 同一プロバイダ内なら session_affinity 不要。LiteLLM の設定例そのまま適用可能 |
| ウォーマー導入検討 | **低** | 効果が ±2% であり、現状のコスト最適化優先度からは低い |

### 5.3 設定例（オージャスト環境）

```yaml
# LiteLLM config.yaml での Claude ファミリールーティング
model_list:
  - model_name: claude-haiku-4-5
    litellm_params:
      model: anthropic/claude-haiku-4-5
      api_key: os.environ/ANTHROPIC_API_KEY
  - model_name: claude-sonnet-5
    litellm_params:
      model: anthropic/claude-sonnet-5
      api_key: os.environ/ANTHROPIC_API_KEY
  - model_name: claude-opus-5
    litellm_params:
      model: anthropic/claude-opus-5
      api_key: os.environ/ANTHROPIC_API_KEY

  - model_name: smart-router
    litellm_params:
      model: auto_router/complexity_router
      complexity_router_config:
        tiers:
          SIMPLE:    claude-haiku-4-5
          MEDIUM:    claude-sonnet-5
          COMPLEX:   claude-opus-5
          REASONING: claude-opus-5
        classifier_type: heuristic
      complexity_router_default_model: claude-sonnet-5
```

---

## 6. 残課題

- [ ] オージャストの実際の委譲パターン（監督→安いレーン→監督）でキャッシュ温存率を実測（x0109 の残TODOと統合）
- [ ] LiteLLM Auto-Router Benchmarks タブに自社トラフィックを流し、実測値を取得
- [ ] キャッシュ非決定性（Same Request, Different Answer）がオージャストの自動化品質に与える影響を定量評価
- [ ] Claude ファミリー内ルーティング（Haiku→Sonnet→Opus）と現行のクロスプロバイダ委譲（Claude→DeepSeek）のコスト比較

---

## 7. 関連資産

| 資産 | 関係 |
|------|------|
| `research/ai-news-x0103-litellm-router-prompt-cache.md` | 同一トピックの初期調査。X-0117 はベンチマーク詳細とウォーマー評価を追加 |
| `docs/ai-news-x0109-llm-prompt-caching-router-cost-optimization.md` | 学術研究を含む広範な統合。X-0117 は LiteLLM 単体の完全再現 |
| `research/ai-news-x0110-claude-code-litellm-gemini-cache.md` | Claude Code × LiteLLM × Gemini キャッシュの実測 |
| `research/ai-news-x0111-infron-vs-openrouter-routing-cache.md` | Infron vs OpenRouter のルーティング＋キャッシュ比較 |
| `tools/codex-do.mjs` | 委譲ルーター（キャッシュ非考慮の現状実装） |