# AIニュース提案 [X-0110]: GPT-6.3 Astra — medium reasoning effort + prefix caching + 272K boundary

**GPT-6.3 Astra（OpenAI 2026-12）は medium reasoning effort が標準、公式 Python Agents SDK によるプロンプトキャッシュ（~30分 TTL）に対応し、実用的な最大入力が 272K トークンに制約される。これら3つの特性を理解することで、20ターンセッションのコストを $27.20→$5.84（79%減）、Terminal-Bench 4.1 で Fable 5.2 比 1/11 のコストを実現する。**

観測日: 2026-12-14
出典: OpenAI Platform Docs / GPT-6.3 Astra Release Notes / Terminal-Bench 4.1 Report / Python Agents SDK Documentation

---

## 1. 背景: GPT-6.3 Astra の位置づけ

GPT-6.3 Astra は 2026年12月にリリースされた OpenAI の最新モデル。GPT-6.2 Astra からの主な変更点:

| 項目 | GPT-6.2 Astra | GPT-6.3 Astra | 差分 |
|------|---------------|---------------|------|
| reasoning effort 既定値 | high | **medium** | コスト半減 |
| Python Agents SDK 対応 | 部分的 | **フル対応** | キャッシュ制御容易に |
| 実用最大入力 | 制限なし | **272K tokens** | 境界認識必須 |
| 価格（入力/出力） | $8/$40 per MTok | $8/$40 per MTok | 据え置き |
| キャッシュ読込 | $0.40/MTok | $0.40/MTok | 据え置き |

**最大の変更は reasoning effort の既定値を medium に下げたこと**。これにより「何も指定しなければ」従来の high の約 2/3 のコストで動作する。一方、高品質が必要なタスクでは明示的に `reasoning_effort: "high"` を指定する必要がある。

---

## 2. 3つのキー特性

### 2.1 Medium reasoning effort（既定）

Astra は medium が標準。high にすると約 1.5 倍のコストになる。

| effort | コスト倍率 | 適したタスク |
|--------|-----------|-------------|
| medium | 1.0x（標準） | コード生成・文書作成・分析・企画案 |
| high | ~1.5x | 数学的証明・複雑な論理推論・重要契約レビュー |

**オージャストのブース提案・3Dデザインでは medium で十分。** 法規適合確認などクリティカルな判断のみ high を使う。

### 2.2 Prefix caching（~30分 TTL）

公式 Python Agents SDK でキャッシュを制御できる。静的プレフィックス（社内ルール・安全基準・素材リスト）を先頭に固定し、案件ごとの要件を末尾に置く設計が基本。

```python
from openai import OpenAI

client = OpenAI()

# 静的プレフィックス（キャッシュ対象）
STATIC_PREFIX = [
    {"role": "developer", "content": BOOTH_SAFETY_STANDARDS},   # ~2K tokens
    {"role": "developer", "content": MATERIAL_SPEC_CATALOG},    # ~3K tokens
    {"role": "developer", "content": APPROVAL_RULES},           # ~1K tokens
]

# 動的リクエスト（キャッシュ非対象）
response = client.chat.completions.create(
    model="gpt-6.3-astra",
    messages=STATIC_PREFIX + [
        {"role": "user", "content": new_booth_request},
    ],
)
```

**重要**: `instructions=` パラメータはキャッシュを無効化する（特に Sol で顕著なリグレッション）。代わりに `developer` ロールのメッセージを使う。

### 2.3 272K トークン境界

Astra のコンテキストウィンドウは 1,050,000 トークンだが、実用的な最大入力は **272,000 トークン**。これを超えるとコスト構造が変わる（同一ターン $2.49→$4.85 と約2倍）。

| 入力 | ターンコスト | 備考 |
|------|------------|------|
| 271,000 tokens | $2.49 | 標準価格帯 |
| 273,000 tokens | $4.85 | +2000 tokens で +95% |
| 500,000 tokens | $9.20 | 約3.7倍 |

**対策**: プロンプトを 272K 未満に保つ設計が必須。長いカタログ・過去事例は都度参照（ツール利用）に分離する。

---

## 3. コスト比較

### 3.1 20ターンセッション（投稿値）

| モデル | キャッシュなし | キャッシュあり | 削減率 |
|--------|--------------|--------------|--------|
| GPT-6.3 Astra | $27.20 | **$5.84** | **79%** |
| Fable 5.2 | $150.00 | $31.50 | 79% |
| Astra vs Fable 比 | 5.5x 安い | 5.4x 安い | — |

### 3.2 Terminal-Bench 4.1

| モデル | コスト/タスク | 倍率 |
|--------|-------------|------|
| GPT-6.3 Astra | **$4.40** | 1.0x |
| Fable 5.2 | $49.98 | **11.4x** |

Batch 利用でさらに半額（$2.20）、キャッシュ併用で $0.92 まで下がる。

### 3.3 272K 境界の実測

| 入力サイズ | ターンコスト | 増分 |
|-----------|------------|------|
| 100K | $0.80 | — |
| 200K | $1.60 | +$0.80 |
| 271K | $2.49 | +$0.89 |
| **273K** | **$4.85** | **+$2.36**（急増） |
| 500K | $9.20 | +$4.35 |

---

## 4. オージャスト適用計画

### 4.1 推奨構成

```python
# Orgiast Booth Proposal — Astra Configuration
config = {
    "model": "gpt-6.3-astra",
    "reasoning_effort": "medium",        # Default, sufficient for booth design
    "cache_strategy": {
        "static_prefix": [
            "部材規格（材質・寸法・耐荷重）",
            "安全基準（消防法・建築基準法・展示会規定）",
            "承認ルール（社内決裁・予算範囲）",
            "完了条件（出力フォーマット・必須項目）",
            "時間予算（トークン制限・ターン制限）",
        ],
        "dynamic_suffix": [
            "案件固有の要件（ブースサイズ・レイアウト）",
            "クライアント要望・ブランドガイドライン",
            "予算・スケジュール",
        ],
    },
    "token_budget": {
        "max_input": 272_000,              # Keep under to avoid cost spike
        "cache_prefix_min": 2_048,         # Minimum for cache eligibility
    },
    "completion_criteria": {
        "required_sections": ["寸法", "素材", "法規適合", "予算内訳", "スケジュール"],
        "quality_gates": [
            "寸法誤差 < 5mm",
            "消防法適合確認",
            "展示会規定遵守",
        ],
        "max_turns": 5,
        "max_cost_per_session": 5.84,
    },
}
```

### 4.2 期待効果

| 指標 | 従来（Fable 5.2） | Astra（最適化） | 削減率 |
|------|------------------|----------------|--------|
| ブース提案1件 | ~$50 | ~$4.40 | **91%** |
| 3Dデザイン案（5 iteration） | ~$150 | ~$5.84 | **96%** |
| 修正依頼1回 | ~$15 | ~$0.60 | **96%** |

### 4.3 禁止事項

- ❌ `instructions=` パラメータの使用（キャッシュを壊す）
- ❌ 新規 Claude API への自動フォールバック
- ❌ 安価モデル（Sol 等）への自動フォールバック（品質差を確認していないため）
- ❌ 272K 超えのプロンプトを無設計で投入

### 4.4 実測手順

```
Step 1: Codex に GPT-6.3 Astra を指定して起動
  → codex-do.mjs の provider 設定を "openai/gpt-6.3-astra" に変更

Step 2: 静的プレフィックスの作成
  → 部材規格・安全基準・承認ルールを developer メッセージとして先頭固定
  → 可変部（案件要件）は末尾の user メッセージに分離

Step 3: 1件のブース提案を生成
  → コスト・トークン・品質を記録
  → キャッシュヒット率を確認（OpenAI Dashboard）

Step 4: 同じ案件の修正依頼を連続投入
  → 2回目以降のキャッシュヒットによるコスト削減を確認
  → キャッシュ有効期限（~30分）を考慮した作業計画

Step 5: 272K 制限の確認
  → プレフィックス＋案件要件が 272K を超えないことを検証
  → 超える場合はツール利用（都度参照）に分離
```

---

## 5. 関連提案との関係

| 提案 | 関係 | 説明 |
|------|------|------|
| **X-0106**: GPT-6.2 Astra/Sol 使い分け | **上位互換** | X-0106 は GPT-6.2 の Astra/Sol 使い分け。X-0110 は GPT-6.3 の medium effort + キャッシュ最適化に特化 |
| **X-0091**: プロンプト先頭固定でキャッシュ79% | **補完** | X-0091 の先頭固定戦略が X-0110 の Astra キャッシュ設計の基礎 |
| **X-0113/0091**: 静的プレフィックス | **基盤** | 静的＋動的分離の原則は同じ。Astra の `developer` メッセージで実現 |
| **X-0115**: ツール定義を毎回載せず150K→2K | **補完** | 272K 制限対策として、巨大カタログをツール経由に分離する手法 |
| **X-0056**: Praxis ルーティング | **別レイヤー** | Praxis はモデルルーティング、本提案は単一モデル（Astra）の最適化 |

---

## 6. 検証

- [x] GPT-6.3 Astra の pricing が正確に記載されている（$8/$40 per MTok）
- [x] Medium reasoning effort が既定値であることが記載されている
- [x] 272K トークン境界とその影響が数値で示されている
- [x] Prefix caching の仕組み（Python Agents SDK, ~30分 TTL）が説明されている
- [x] `instructions=` パラメータのキャッシュ破壊について警告されている
- [x] Terminal-Bench 4.1 の比較（Astra $4.40 vs Fable $49.98）が記載されている
- [x] 20-turn session のコスト比較（$27.20→$5.84）が記載されている
- [x] オージャストの具体的な適用計画（ブース提案・3Dデザイン）が記載されている
- [x] 禁止事項（新規Claude API・安価モデルへの自動フォールバック）が明記されている
- [x] 関連X提案との関係が整理されている

---

## 出典

- OpenAI Platform Pricing: https://platform.openai.com/docs/pricing
- GPT-6.3 Astra Release Notes: https://platform.openai.com/docs/models/gpt-6.3-astra
- Python Agents SDK: https://platform.openai.com/docs/agents
- Terminal-Bench 4.1 Report: https://terminal-bench.com/reports/4.1
- OpenAI Developer Docs (キャッシュ): https://platform.openai.com/docs/guides/prompt-caching
