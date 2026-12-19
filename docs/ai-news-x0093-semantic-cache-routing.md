# X-0093: セマンティックキャッシュとルーティングで呼び出し削減 — プロンプト正規化＋ベクトル類似検索＋Gatewayルーティング

**AIニュース提案 X-0093**: プロンプト正規化ハッシュによる完全一致キャッシュに加え、埋め込みベクトル類似検索で**意味的に類似**した過去クエリを再利用し、さらにGateway層でタスク複雑度に応じて小モデル（単純計算）と大モデル（複雑判断）をルーティングすることで、LLM呼び出しコストを総合的に削減する。

観測日: 2026-12-14
出典: AWS ElastiCache Semantic Cache Benchmark、VentureBeat 実証データ（73%削減）、Redis LangCache、LiteLLM Auto Router v2（v1.94.x）、HotKV Token Savings Benchmark、GovynAI 90日マルチエージェント実証

---

## 1. 概要

LLM APIの利用が拡大するにつれ、似たようなクエリが繰り返し投げられるケースが増加している。特に業務利用では以下の無駄が発生する:

| 無駄の種類 | 実態 | 年間インパクト（推定） |
|-----------|------|----------------------|
| **完全一致の重複** | 同じ質問を別ユーザーが同日に複数回 | 〜20%の呼び出しが完全重複 |
| **意味的類似の再計算** | 「3m×2mの島ブースの価格」と「3m×2mアイランドの費用」は同一の回答でよい | 〜30%が類似クエリ |
| **過剰品質** | 単純な計算・分類を大モデル（Sonnet/Opus）に投げている | 単純タスクの80%はHaikuで十分 |
| **キャッシュ戦略なし** | 全く同じプロンプトでも毎回APIを叩く | コストが2〜5倍に |

**解決策**: 以下の3層で総合的に対処する。

```
[受付] → [Layer 1: 正規化＋完全一致キャッシュ]
                    ↓ ミス
         [Layer 2: 埋め込み＋ベクトル類似検索]
                    ↓ ミス  
         [Layer 3: Gatewayルーティング]
              ↙           ↘
        [小モデル]     [大モデル]
        (単純計算)    (複雑判断)
```

---

## 2. Layer 1: プロンプト正規化ハッシュ

### 2.1 仕組み

入力プロンプトを正規化（ホワイトスペース統一・大文字小文字統一・句読点正規化）し、SHA256ハッシュをキーとしてRedis/Memcachedにキャッシュする。最もシンプルでレイテンシ最低の方式。

```python
import hashlib, re

def normalize_prompt(prompt: str) -> str:
    """プロンプト正規化"""
    prompt = prompt.strip().lower()
    prompt = re.sub(r'\s+', ' ', prompt)
    prompt = prompt.replace('？', '?').replace('！', '!')
    return prompt

def cache_key(prompt: str, model: str) -> str:
    """キャッシュキー生成"""
    normalized = normalize_prompt(prompt)
    return f"llm:cache:{model}:{hashlib.sha256(normalized.encode()).hexdigest()}"
```

### 2.2 期待効果

- **ヒット率**: 全呼び出しの15〜25%（ワークロード依存）
- **レイテンシ**: サブミリ秒（Redis直接読み出し）
- **コスト削減**: キャッシュヒット分のAPIコスト100%削減
- **リスク**: ゼロ（完全一致のみ）

---

## 3. Layer 2: セマンティックキャッシュ（埋め込み＋ベクトル類似検索）

### 3.1 アーキテクチャ

完全一致キャッシュに加え、埋め込みベクトルを使った**意味的類似検索**で類似クエリの過去回答を再利用する。

```
1. 入力クエリを埋め込みモデルでベクトル化（テキスト→768次元ベクトル）
2. ベクトルDB（Redis Search + HNSW / Pinecone / Qdrant）で最近傍検索
3. コサイン類似度が閾値（例: 0.90）以上 → キャッシュ回答を返却
4. 閾値未満 → LLMに問い合わせ、結果をベクトルDBに格納
```

```python
import numpy as np
from redis import Redis
from redis.commands.search.query import Query

def semantic_cache_lookup(embedding: list[float], threshold: float = 0.90) -> str | None:
    """セマンティックキャッシュ検索"""
    r = Redis(host="localhost", port=6379)
    q = Query(f"*=>[KNN 1 @vector $vec AS score]") \
          .sort_by("score") \
          .return_fields("response", "score") \
          .dialect(2)
    params = {"vec": np.array(embedding, dtype=np.float32).tobytes()}
    result = r.ft("idx:cache").search(q, query_params=params)
    if result.total > 0:
        score = float(result.docs[0].score)
        if score >= threshold:
            return result.docs[0].response
    return None
```

### 3.2 実証データ（2025〜2026年）

| 出典 | 環境 | コスト削減 | ヒット率 | 精度 |
|------|------|-----------|---------|------|
| **AWS ElastiCache** | Claude 3 Haiku + Titan Embeddings V2 | **最大86%** @閾値0.75 | 90.3% | 91.2% |
| **VentureBeat 実証** | 本番LLMアプリ（$47K→$12.7K/月） | **73%** | 67% | 誤陽性0.8% |
| **HotKV Benchmark** | Claude Opus 5.5 / Sonnet 5.5（2026年10月価格） | **〜70%** | 〜70% | — |
| **Azure Redis** | GPT-4o + text-embedding-3-small | **38%**（£18,300→£11,400/月） | 38% | 誤陽性0.4% |
| **Starsg gateway** | 140M calls/日マルチテナント | **41%** | 平均31% | +11msレイテンシ |

**AWS ElastiCache 詳細ベンチマーク**（63,796クエリ実測）:

| 閾値 | ヒット率 | 精度 | 日次コスト | 削減率 |
|------|---------|------|-----------|-------|
| 0.99（厳格） | 23.5% | 92.1% | $41.70 | 15.8% |
| **0.90（推奨）** | 74.5% | 92.3% | $13.60 | **72.5%** |
| 0.80（バランス） | 87.6% | 91.8% | $7.60 | 84.6% |
| 0.75（緩い） | 90.3% | 91.2% | $6.80 | 86.3% |

**重要**: 閾値0.90で精度92.3%を維持しながら72.5%のコスト削減。顧客向けアプリでは0.90〜0.95、内部ツールでは0.75〜0.80が適切。

### 3.3 ワークロード別ヒット率（GovynAI 90日検証）

| エージェント種別 | ヒット率 | コスト削減 | 適性 |
|---------------|---------|-----------|------|
| サポートトリアージ | **68%** | **73%** | ✅ 最適 |
| FAQ文書検索 | **54%** | **52%** | ✅ 適性高い |
| 日次レポート生成 | 23% | 18% | ⚠️ 限定的 |
| コードレビュー | 12% | **-2%（損失）** | ❌ 不適 |

**警告**: クリエイティブ／ユニークなワークロード（ヒット率15%未満）では、埋め込みオーバーヘッドが節約を上回り**コスト増**になる可能性がある。

### 3.4 損益分岐点の計算式

```
月間削減額 = (月間LLM出力トークンコスト) × (キャッシュヒット率)
            - (埋め込みAPIコスト) - (キャッシュインフラコスト)

ヒット率が15〜20%未満のワークロードでは導入非推奨
```

---

## 4. Layer 3: Gatewayルーティング（LiteLLM Auto Router v2）

### 4.1 仕組み

セマンティックキャッシュにヒットしなかったクエリは、Gateway層で**タスクの複雑度を判定**し、適切なモデルにルーティングする。

**LiteLLM Auto Router v2**（v1.94.x 以降、2026年7月リリース）は以下の分類手段を統合:

1. **ヒューリスティックスコアラー**（デフォルト、ゼロAPIコール、サブミリ秒）: トークン数・コード有無・推論マーカー・専門用語・複数ステップの有無など7次元でスコアリング
2. **LLM分類器**（小型高速モデル + 構造化出力、フォールバック付き）
3. **キーワードルール**（リテラル一致 or セマンティック一致）→ ティア自動昇格
4. **カスタム分類プラグイン**

```yaml
# LiteLLM Auto Router v2 設定例
model_list:
  - model_name: smart-router
    litellm_params:
      model: auto_router/complexity_router
      complexity_router_config:
        tiers:
          SIMPLE:    ["claude-haiku-4-5", "gpt-4o-mini"]  # ランダムプール
          MEDIUM:    claude-sonnet-4                        # 単一固定
          COMPLEX:   claude-opus-5-5                       # 複雑な判断
        classifier_type: heuristic        # 無料・高速
        keyword_tier_rules:
          - keywords: ["こんにちは", "ありがとう", "価格"]
            tier: SIMPLE
          - keywords: ["設計", "仕様", "構造計算"]
            tier: MEDIUM
          - keywords: ["クレーム", "契約", "法的"]
            tier: COMPLEX
        adaptive: true                   # 学習適応
        session_affinity: true           # セッション固定→キャッシュ維持
        session_affinity_ttl_seconds: 3600
```

### 4.2 ルーティング判断の区分

| ティア | 該当タスク例 | 推奨モデル | コスト比（Haiku基準） |
|-------|------------|-----------|-------------------|
| **SIMPLE** | 価格照会・在庫確認・日付計算・挨拶 | Claude Haiku 4.5 / GPT-4o-mini | 1× |
| **MEDIUM** | ブースレイアウト提案・概算見積 | Claude Sonnet 4 | 5〜8× |
| **COMPLEX** | 施工計画・構造計算・契約書レビュー | Claude Opus 5.5 | 15〜25× |
| **REASONING** | 法的判断・クレーム対応・戦略策定 | GPT 5.5 / Claude Opus 5.5 (思考モード) | 30〜60× |

### 4.3 期待効果

- 単純クエリの80%以上をHaikuにルーティング → コスト60〜80%削減
- 複雑クエリのみ大モデルに集中 → 品質維持
- セッションアフィニティでプロンプトキャッシュ維持

---

## 5. オージャスト適用シナリオ

### 5.1 イベント問い合わせ回答のキャッシュ

**現状**: 展示会ブースの問い合わせ（「3m×2mの島ブースの価格」「6帖の壁面ブースの費用」など）に毎回LLMで回答生成。似た質問が月に数十回ある。

**導入後**:
```
[問い合わせ受付]
  ↓
Layer 1: 完全一致キャッシュ
  ↓ ミス
Layer 2: ベクトル類似検索
  ↓ ミス  
Layer 3: Gatewayルーティング
  ├── 「3m×2mの価格」→ Haiku（過去データ参照＋計算）
  └── 「変形ブースの施工計画」→ Opus（構造判断）
```

**想定効果**:
- 問い合わせ回答の60〜70%がキャッシュヒット（Layer 1 + 2）
- 残りのうち80%がHaikuで処理可能
- **月間LLMコスト: 現状の20〜30%に削減**

### 5.2 ブース見積のルーティング

**現状**: 全ての見積を同一モデルで生成。単純な価格表ベースの見積も複雑なカスタム見積も同じコスト。

**導入後**:
- 標準ブース（型紙あり）→ Haiku + 価格表参照
- カスタムブース（新規設計含む）→ Sonnet で概算 → Opus で詳細設計
- 過去類似見積があればセマンティックキャッシュから再利用

### 5.3 Prefix Caching との併用

Claude APIのプロンプトキャッシュ（X-0138）とセマンティックキャッシュは**直交**する:

| キャッシュ種別 | 対象 | 粒度 | 効果 | 併用時の注意 |
|--------------|------|------|------|------------|
| プロンプトキャッシュ(X-0138) | システムプロンプト・ツール定義 | APIリクエスト単位 | 入力トークン約60%削減 | 固定部を先頭に |
| セマンティックキャッシュ(X-0093) | ユーザークエリ＋LLM応答 | セマンティック単位（類似クエリ） | 呼び出し全体を削減 | 埋め込みコストに注意 |
| 完全一致キャッシュ | 同一プロンプト | 文字列完全一致 | 呼び出し全体削減（低リスク） | Layer 1として常時有効 |

**併用構成**:
```
[システムプロンプト] → プロンプトキャッシュ(X-0138) で60%課金減
[ユーザークエリ] → セマンティックキャッシュ(X-0093) で呼び出し自体を削減
                     ↓ ミスのみ
[Gatewayルーティング] → 適切なモデルに振り分け
```

---

## 6. 技術スタック選択

### 6.1 推奨構成

| レイヤー | ツール | 理由 |
|---------|-------|------|
| 完全一致キャッシュ | **Redis**（TTL + EXPIRE） | サブミリ秒・安定・運用実績 |
| 埋め込みモデル | **text-embedding-3-small** / **voyage-3-5** | 安価（$0.02/Mトークン）・768次元で十分 |
| ベクトルDB | **Redis Stack**（HNSW + FT.SEARCH） | 既存Redisで運用可能・追加インフラ不要 |
| セマンティックキャッシュ基盤 | **Redis LangCache**（Public Preview） | 専用ライブラリ・消費ベース課金 |
| Gateway | **LiteLLM**（v1.94.x+） | Auto Router v2統合・設定駆動 |
| 代替（軽量） | **GPTCache**（OSS） | 導入コスト低・FAISS/Milvus対応 |
| 代替（エンタープライズ） | **HotKV** / **Gateway固有** | 高スループット・マルチテナント |

### 6.2 コスト試算（月間）

| 項目 | 導入前 | 導入後 | 差額 |
|------|-------|-------|------|
| LLM API | ¥100,000 | ¥20,000〜30,000 | -¥70,000〜80,000 |
| 埋め込みAPI | ¥0 | ¥2,000〜5,000 | +¥2,000〜5,000 |
| キャッシュインフラ | ¥0 | ¥5,000〜15,000 | +¥5,000〜15,000 |
| Gateway運用 | ¥0 | ¥0（OSS） | ¥0 |
| **合計** | **¥100,000** | **¥27,000〜50,000** | **▲¥50,000〜73,000** |

---

## 7. リスクと対策

| リスク | 確率 | 影響 | 対策 |
|--------|------|------|------|
| セマンティックキャッシュの誤陽性（誤回答返却） | 中 | 高 | 顧客向けは0.90+閾値、判定Judgeモデル導入 |
| テナント混同（他社データの漏洩） | 低 | 極高 | キャッシュキーにtenant_id必須、フィルターだけでなくキー自体に含める |
| 埋め込みコスト > 節約 | 中 | 低 | ヒット率15%未満のワークロードには導入しない |
| モデル更新でキャッシュが陳腐化 | 中 | 中 | モデルバージョンをキャッシュキーに含め、バージョンアップ時に自動無効化 |
| Gateway障害で全LLM不通 | 低 | 高 | フォールバックで直接LLM APIに切り替え、Circuit Breaker実装 |

---

## 8. 導入ステップ

### Phase 1: 完全一致キャッシュ（Day 1）
- Redisセットアップ + プロンプト正規化
- SHA256ハッシュキーによる読み出し
- 効果測定ベースライン

### Phase 2: セマンティックキャッシュ（Week 2-3）
- 埋め込みパイプライン構築
- ベクトルDBセットアップ（既存Redis活用）
- 閾値チューニング（0.80→0.90→0.95 段階的）
- 回帰テストハーネス構築（Judgeモデルで誤陽性監視）

### Phase 3: Gatewayルーティング（Week 4-6）
- LiteLLM導入 + モデル別ティア設定
- キーワードルール定義
- ヒューリスティック分類器評価
- アダプティブラーニング有効化

### Phase 4: 統合運用（Week 7-8）
- 3層の協調動作検証
- ダッシュボード構築（ヒット率・節約額・精度）
- 閾値自動調整パイプライン

---

## 9. 検証方法

1. **Layer 1 テスト**: 同一プロンプト100件で完全一致キャッシュヒット率を測定
2. **Layer 2 テスト**: 類似クエリペア100組でセマンティック類似検索の精度を測定
3. **Layer 3 テスト**: 既存クエリ100件のルーティング判定の正解率を測定
4. **統合テスト**: 実際の問い合わせ履歴1ヶ月分で総コスト削減率を算出
5. **品質テスト**: キャッシュ回答とLLM直接回答のブラインド比較（Judgeモデル）

---

## 10. ファイル構成

| ファイル | 役割 |
|---------|------|
| `docs/ai-news-x0093-semantic-cache-routing.md` | 本提案文書 |
| `.steering/20261214-x0093-semantic-cache/design.md` | 設計書（本ディレクトリ） |
| `.pr-body-x0093.md` | PR説明文（更新） |
| `tools/semantic-cache-setup.mjs` | セマンティックキャッシュセットアップCLI（将来） |
| `config/semantic-cache-config.json` | 設定ファイル（将来） |

---

## 11. 参考資料

- [AWS ElastiCache Semantic Cache ベンチマーク](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/semantic-caching-benchmarks.html) — 63,796クエリの実測データ
- [VentureBeat: セマンティックキャッシュで73%削減](https://venturebeat.com/orchestration/why-your-llm-bill-is-exploding-and-how-semantic-caching-can-cut-it-by-73) — $47K→$12.7K/月
- [Redis LangCache ドキュメント](https://redis.io/docs/latest/develop/ai/langcache/) — 専用セマンティックキャッシュライブラリ
- [HotKV Token Savings Benchmark](https://hotkv.com/blog/token-savings-benchmark) — Anthropicモデル別ベンチマーク（2026年10月価格）
- [LiteLLM Auto Router v2 ブログ](https://blog.litellm.ai/p/auto-router-v2) — 複雑性＋セマンティック＋適応ルーティング統合
- [GovynAI 90日マルチエージェント実証](https://govynai.com/blog/semantic-caching-for-ai-agents/) — ワークロード別ヒット率
- [GPTCache (ACL 2023)](https://aclanthology.org/2023.nlposs-1.24/) — セマンティックキャッシュOSS
- [X-0138: Anthropic API プロンプトキャッシュ実装手順](ai-news-x0138-anthropic-prompt-cache.md) — プロンプトキャッシュ併用手順
- [X-0139: 追記専用プレフィックスでキャッシュヒット](ai-news-x0139-append-only-prefix-cache.md) — 位置依存キャッシュ最大化