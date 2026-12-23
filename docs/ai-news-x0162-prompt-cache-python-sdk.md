# AIニュース提案 [X-0162]: 公式Python SDKでプロンプトキャッシュ + reasoning状態維持 + バックグラウンド実行

**公式Python SDKのプロンプトキャッシュ実装パターン、`thinking`（拡張思考）との共存方法、バックグラウンド実行の移行手順を実コードで示す。オージャストではブース標準仕様＋過去事例を固定プレフィックスとしてキャッシュし、個別提案生成時のヒット率とコストを公式手順で測定する。**

> **注意**: 本提案はX-0151から番号変更（X-0151は別テーマ「PDFローカル変換」で既使用のため）。X-0111（公式有効化と検証）・X-0154（90%再利用）を補完し、Python SDK実装・reasoning共存・background実行の3点に特化する。

観測日: 2026-12-16
出典:
- Anthropic Prompt Caching 公式ドキュメント — https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching (Anthropic)
- Anthropic Python SDK — https://github.com/anthropics/anthropic-sdk-python (GitHub)
- Anthropic Cookbook — https://github.com/anthropics/anthropic-cookbook (GitHub)
- Anthropic Extended Thinking — https://docs.anthropic.com/en/docs/build-with-claude/extended-thinking (Anthropic)
- Anthropic Message Batches — https://docs.anthropic.com/en/docs/build-with-claude/message-batches (Anthropic)
- X-0111: 公式プロンプトキャッシュの有効化と検証 — `docs/ai-news-x0111-official-prompt-cache.md`
- X-0154: 90%超キャッシュ再利用でエージェント経済性改善 — `docs/ai-news-x0154-cache-reuse-agent-economy.md`
- X-0155: モデル固定でKVキャッシュ維持しクォータ節約 — `docs/ai-news-x0155-model-lock-kv-cache.md`

---

## 1. なぜPython SDKか: 既存記事との違い

X-0111はTypeScript実装・公式値の検証に焦点、X-0154は経済性とヒット率目標に焦点。本記事は以下を補完する:

| 視点 | X-0111 | X-0154 | X-0162（本記事） |
|------|--------|--------|----------------|
| 言語 | TypeScript | 概念・試算 | **Python SDK** |
| Reasoning | 未記載 | 未記載 | **thinkingとの共存方法** |
| 実行モード | 同期 | 同期 | **background実行** |
| プレフィックス内容 | ブースガイドライン | 汎用エージェント | **ブース標準＋過去事例** |
| Cookbook参照 | なし | なし | **公式Cookbookパターン** |

## 2. Python SDK での実装パターン

### 2.1 基本: system + cache_control

```python
from anthropic import Anthropic

client = Anthropic()

# 固定プレフィックス（ブース標準仕様＋過去事例）を system に置き、
# 最終ブロックに cache_control を付与
SYSTEM_PROMPT = [
    {
        "type": "text",
        "text": "あなたは展示会ブースのデザイン提案を行うアシスタントです。"
    },
    {
        "type": "text",
        "text": (
            "## ブランドガイドライン\n"
            "- ロゴ余白: 上下左右50mm以上\n"
            "- 配色: プライマリ #1A3A5C、セカンダリ #C4A962\n"
            "- 書体: 見出し Noto Sans JP Bold、本文 Noto Sans JP Regular\n"
            "## 標準ブース仕様\n"
            "- 基本サイズ: 3m×3m（小間）、6m×3m（中）、9m×6m（大）\n"
            "- 天井高制限: 3.5m以内（展示ホール標準）\n"
            "- 搬入動線: 幅1.8m以上確保\n"
            "## 過去事例\n"
            "- 2026年秋: 6m小間・LED壁面＋インタラクティブパネル（製造業B社）\n"
            "- 2026年夏: 9m小間・サウンドブース＋実機展示（電機メーカーC社）\n"
            "- 2026年春: 3m小間・ミニマル構成＋大型モニター1台（スタートアップD社）\n"
            "## 出力形式\n"
            "- 平面図: SVGフォーマット\n"
            "- 立面図: 正面/右/左の3面\n"
            "- 色彩指定: RGB + 色見本コード\n"
            "- 見積内訳: 項目別に概算"
        ),
        "cache_control": {"type": "ephemeral"}
    }
]

# 可変部分（会場名、小間番号、クライアント名、今回の要望）は messages に
response = client.messages.create(
    model="claude-sonnet-5-5-20261216",
    max_tokens=4096,
    system=SYSTEM_PROMPT,
    messages=[
        {
            "role": "user",
            "content": "【今回の案件】会場: 東京ビッグサイト、小間番号: 6-12、"
                       "クライアント: 精密機器E社、要望: ミニマルで高級感のある"
                       "デザイン、予算: 300万円"
        }
    ]
)

# キャッシュ統計の読み取り
print(f"Cache created: {response.usage.cache_creation_input_tokens}")
print(f"Cache read: {response.usage.cache_read_input_tokens}")
print(f"Input: {response.usage.input_tokens}")
```

### 2.2 ブレークポイントの配置戦略

SDKでは `cache_control` を system の最終ブロック（推奨）または messages 配列に付与する。

**system 末尾に置く理由**:
```
tools → system → messages
                   ↑
             ここに cache_control を置くと
             tools + system が丸ごとキャッシュ対象になる
```

```python
# messages 内の固定部分にも付けられる（最大4ブレークポイント）
messages=[
    {
        "role": "user",
        "content": [
            {
                "type": "text",
                "text": LONG_CONTEXT_PART,
                "cache_control": {"type": "ephemeral"}
            },
            {
                "type": "text",
                "text": DYNAMIC_QUERY
            }
        ]
    }
]
```

### 2.3 応答からのキャッシュ統計取得

```python
# 公式SDK: usage フィールドから3種類のトークン数が取れる
cache_hit_ratio = (
    response.usage.cache_read_input_tokens /
    (response.usage.input_tokens + response.usage.cache_creation_input_tokens
     + response.usage.cache_read_input_tokens)
)
```

**注意**: キャッシュが全く効かない場合、`cache_creation_input_tokens` と `cache_read_input_tokens` は両方とも `0` になる（エラーにならず黙ってスキップ）。最小トークン数を確認する（Sonnet 5.5 は 512 トークン以上必要）。

---

## 3. Reasoning（拡張思考）とキャッシュの共存

### 3.1 問題: thinking ブロックがキャッシュを壊す

`thinking`（`extended thinking` / `thinking` パラメータ）を有効にすると、モデルが内部思考を出力するための `thinking` ブロックが会話に挿入される。このブロックは **メッセージ内容の一部としてAPIに送り返されない**（次リクエストの `messages` には `thinking` ブロックを含めない）。

しかし以下の点でキャッシュと競合する:

| 問題 | 原因 | 影響 |
|------|------|------|
| **thinking ブロックの送信** | `thinking` ブロックを `messages` に含めて送信するとAPIエラー | アシスタントの応答から `thinking` を取り除く処理が必要 |
| **長いthinking時間** | キャッシュTTL（5分）を超える思考時間 | 思考中にキャッシュ失効 |
| **モデル切替** | reasoning 対応モデル（Sonnet 5.5）に固定しないとキャッシュ破棄 | X-0155 のモデル固定が前提 |

### 3.2 解決: thinking ブロックを除外して次のリクエストを構築

```python
def build_next_messages_without_thinking(prev_response):
    """thinking ブロックを除去して次のリクエスト用 messages を構築"""
    messages = []
    for block in prev_response.content:
        if block.type != "thinking":  # thinking ブロックを除外
            messages.append(block)
    return messages

# マルチターンのループ
all_messages = [{"role": "user", "content": initial_query}]
while True:
    response = client.messages.create(
        model="claude-sonnet-5-5-20261216",
        max_tokens=4096,
        thinking={"type": "enabled", "budget_tokens": 2048},
        system=SYSTEM_PROMPT,  # ここはキャッシュ対象
        messages=all_messages
    )
    # thinking を除外して次へ
    assistant_content = build_next_messages_without_thinking(response)
    all_messages.append({"role": "assistant", "content": assistant_content})
```

### 3.3 キャッシュとthinkingの両立チェックリスト

- [ ] system プロンプトに `thinking` の指示を含めない（system はキャッシュ対象、thinking はメッセージレベル）
- [ ] `thinking` ブロックを messages に含めて送信しない（APIエラー）
- [ ] モデルを reasoning 対応モデルに固定（Sonnet 5.5 / Opus 5.5 以上）
- [ ] 思考予算（budget_tokens）が多すぎないか確認（思考中に TTL 切れしない範囲）
- [ ] `thinking` 有効時の出力トークン上限（max_tokens）は budget_tokens より大きい値に

---

## 4. バックグラウンド実行とキャッシュ

### 4.1 公式SDKのバックグラウンド実行

Anthropic Python SDK は `anthropic.beta.messages.create()` または非同期版（`async`）でバックグラウンド実行をサポートする。

```python
import asyncio
from anthropic import AsyncAnthropic

async def background_generate(client, system_prompt, user_message):
    """非同期でプロンプトキャッシュを活用した生成"""
    response = await client.messages.create(
        model="claude-sonnet-5-5-20261216",
        max_tokens=4096,
        system=system_prompt,
        messages=[{"role": "user", "content": user_message}]
    )
    return response

async def batch_proposals(client, system_prompt, proposals):
    """複数提案を非同期並行で実行（キャッシュは共有）"""
    tasks = [
        background_generate(client, system_prompt, p)
        for p in proposals
    ]
    responses = await asyncio.gather(*tasks)
    return responses
```

### 4.2 バッチAPIとの組み合わせ

Message Batches API（`client.beta.messages.batches.create()`）を使うと非同期待機＋コスト最適化が可能:

```python
import json

# 複数の個別提案をバッチで送信
proposals = [
    {"custom_id": "proposal-001", "params": {
        "model": "claude-sonnet-5-5-20261216",
        "max_tokens": 4096,
        "system": SYSTEM_PROMPT,  # バッチ内の全リクエストで同じ system → サーバー側でキャッシュ共有
        "messages": [{"role": "user", "content": "製造業B社向け、3m小間"}]}
    },
    {"custom_id": "proposal-002", "params": {
        "model": "claude-sonnet-5-5-20261216",
        "max_tokens": 4096,
        "system": SYSTEM_PROMPT,
        "messages": [{"role": "user", "content": "スタートアップD社向け、6m小間"}]}
    }
]

batch = client.beta.messages.batches.create(
    requests=proposals
)

# 完了をポーリング（非同期で待機）
while True:
    batch_status = client.beta.messages.batches.retrieve(batch.id)
    if batch_status.processing_status == "ended":
        for result in client.beta.messages.batches.results(batch.id):
            print(f"{result.custom_id}: "
                  f"cache_read={result.response.usage.cache_read_input_tokens}")
        break
    time.sleep(5)
```

### 4.3 バックグラウンド実行でキャッシュが効く条件

| 条件 | 効く | 効かない |
|------|------|---------|
| 全リクエストで同一 system | サーバー側でキャッシュ共有 | system がリクエストごとに異なる |
| 5分以内の集中実行 | TTL 内で再利用 | 間隔が5分超 → 再書き込み |
| 同一モデル | KVキャッシュ共有 | モデル切替あり（X-0155） |
| バッチAPI | サーバーが最適化 | 個別APIで長時間間隔 |

---

## 5. オージャスト適用: ブース標準＋過去事例の固定プレフィックス

### 5.1 プレフィックス設計

X-0111では「ブランド・寸法・出力形式の固定指示（約8,000トークン）」を推奨。本記事ではさらに **過去事例** を加える:

```
[固定プレフィックス]         [可変部分]
┌──────────────────────┐   ┌──────────────┐
│ ブランドガイドライン   │   │ 会場名        │
│ 標準ブース仕様         │   │ 小間番号      │
│ 過去事例（3〜5件）     │   │ クライアント名  │
│ 出力形式指示           │   │ 今回の要望    │
│ トーン＆マナー         │   │ 予算          │
└──────────────────────┘   └──────────────┘
         ↑                      ↑
    cache_control            cache対象外
```

### 5.2 期待コスト削減

Claude Sonnet 5.5 の価格（2026年12月）で試算:

| シナリオ | 1回の入力コスト | 10回連続の合計 |
|---------|---------------|--------------|
| キャッシュなし（全書き込み） | $0.024（8,000トークン@$3.00/M） | $0.240 |
| 初回書き込み＋9回キャッシュ読取 | $0.030 + 9×$0.0024 | **$0.052** |
| 削減率 | — | **78%** |

初回: 8,000トークン × $3.75/M = $0.030（書き込み）
2回目以降: 8,000トークン × $0.30/M = $0.0024（読み取り）

### 5.3 測定手順（公式SDKのusageを使う）

```python
def measure_cache_efficiency(client, system_prompt, proposals):
    results = []
    for i, proposal in enumerate(proposals):
        resp = client.messages.create(
            model="claude-sonnet-5-5-20261216",
            max_tokens=2048,
            system=system_prompt,
            messages=[{"role": "user", "content": proposal}]
        )
        u = resp.usage
        results.append({
            "turn": i + 1,
            "input_tokens": u.input_tokens,
            "cache_creation": u.cache_creation_input_tokens,
            "cache_read": u.cache_read_input_tokens,
            "hit_ratio": (
                u.cache_read_input_tokens /
                (u.input_tokens + u.cache_creation_input_tokens
                 + u.cache_read_input_tokens)
                if (u.input_tokens + u.cache_creation_input_tokens
                    + u.cache_read_input_tokens) > 0 else 0
            ),
            "cost": (
                u.cache_creation_input_tokens * 3.75 / 1_000_000
                + u.cache_read_input_tokens * 0.30 / 1_000_000
                + (u.input_tokens - u.cache_read_input_tokens) * 3.00 / 1_000_000
            )
        })
    return results
```

---

## 6. 公式Cookbookからの学び

Anthropic Cookbook から以下のパターンが参照できる:

| パターン | ファイル | 適用 |
|---------|---------|------|
| システムプロンプトキャッシュ | `cookbook/prompt_caching.ipynb` | system 末尾に `cache_control` を付与する基本形 |
| 長文コンテキストの分割 | `cookbook/prompt_caching_long_context.ipynb` | ドキュメントを複数ブロックに分割し一部だけキャッシュ |
| マルチターンキャッシュ | `cookbook/prompt_caching_conversation.ipynb` | 会話履歴の先頭部分をキャッシュ |
| バッチAPI+キャッシュ | `cookbook/prompt_caching_batch.ipynb` | 複数リクエストでキャッシュを共有 |

公式Cookbookは `pip install anthropic` で入るSDKと完全互換であり、サンプルコードをそのまま実行できる。

---

## 7. まとめ

| 項目 | X-0111 | X-0154 | X-0162（本記事） |
|------|--------|--------|----------------|
| 言語 | TypeScript | 概念 | **Python SDK** |
| Reasoning 共存 | 未カバー | 未カバー | **thinkingブロック除外パターン** |
| 実行モード | 同期 | 同期 | **非同期 / バッチAPI** |
| プレフィックス | ガイドライン | エージェントプロンプト | **ガイドライン＋過去事例** |
| Cookbook | 未参照 | 未参照 | **公式Cookbookパターン** |

**次のステップ**: この実装パターンを `tools/booth-proposal-generator.mjs` または同等のPythonスクリプトで実装し、実際のブース提案5件でキャッシュヒット率を測定する。測定結果はX-0111の「ブース共通ガイドライン」と比較し、過去事例追加による差分を評価する。
