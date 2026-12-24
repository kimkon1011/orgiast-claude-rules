# X-0139 静的プレフィックスでプロンプトキャッシュを80-95%維持

対象ツール: `tools/static-prefix-cache-kit.mjs`

## なぜ

プロンプトキャッシュは**先頭のバイト一致**でヒットする。ツールスキーマ・会社ポリシー・
標準テンプレートを先頭に固定し、案件データやタイムスタンプを末尾にだけ置くと、
同じ先頭が続く限りキャッシュ読取（通常の 0.05〜0.25 倍の課金）が効き続ける。
先頭に日付・案件名・リクエストIDが1つ混ざるだけで全リクエストがキャッシュミスになる。

## 使い方

```bash
# 静的プレフィックスの構成と prefix_hash を確認
node tools/static-prefix-cache-kit.mjs --report

# 連続リクエストの prefix_hash が一致するか検証（可変値の混入も検出）
node tools/static-prefix-cache-kit.mjs --verify requests.json

# トレースからキャッシュ率と USD コストを集計（目標80%未満で警告）
node tools/static-prefix-cache-kit.mjs --traces traces.json --pricing pricing.json

# モデル変更時にゴールデンセットで再評価（出力を渡したときだけ採点）
node tools/static-prefix-cache-kit.mjs --golden --outputs outputs.json
node tools/static-prefix-cache-kit.mjs --compare baseline.json current.json
```

- `requests.json`: `[{ "system": "...", "prefixHash": "..." }]` または文字列配列
- `traces.json`: `[{ "model", "inputTokens", "cacheReadTokens", "cacheWriteTokens", "outputTokens", "costUsd?" }]`
  - Anthropic の usage は `fromAnthropicUsage()`、OpenAI/OpenRouter は `fromOpenAIUsage()` で変換
- `pricing.json`: `{ "<model>": { "inputPerM", "cacheReadPerM", "cacheWritePerM", "outputPerM" } }`
  - 料金は各プロバイダの公式価格を確認して入れる（ツールは既定値を持たない）

## オージャストでの適用

| 区分 | 内容 |
|---|---|
| 静的プレフィックス | ツールスキーマ（propose_booth / estimate_cost / check_safety）、会社ポリシー、標準小間仕様・安全基準・標準備品・施工ガイドライン |
| 動的テール | クライアント名、展示会名、会場、会期、予算、特別要件、生成時刻 |

標準仕様の本文は `booth-proposal-prompt-builder.mjs` の `buildStaticPrefix()` を
唯一の出所として再利用する。仕様を変えると prefix_hash が変わるので、
変更はまとめて行い、変更後にトレースでキャッシュ率が戻ったことを確認する。

## 注意（断定しない）

- キャッシュが効く最小トークン数はモデルにより異なる（目安 1024 / 2048 / 4096）。
  `--report` は保守的に 1024 で判定し、未満なら警告する。実際の可否は
  トレースの `cache_read_input_tokens`（または `cached_tokens`）で確認する。
- USD コストは `costUsd` か `pricing.json` がある記録だけ集計する。
  無い記録は `unpricedCount` に数え、0 円とみなさない。
- ゴールデンセットは出力を渡さない限り「未評価」を返す（偽の合格を出さない）。

## Python 例（投稿のコード例の考え方を再現）

```python
import hashlib, json

TOOLS = [...]          # 不変のツールスキーマ
POLICY = "..."         # 不変の会社ポリシー
BOOTH_SPEC = "..."     # 標準小間仕様・安全基準・施工ガイドライン

def static_prefix() -> str:
    # キー順に依存しない直列化で、並べ替えによるキャッシュ破壊を防ぐ
    return "\n\n".join([
        "# ツールスキーマ\n" + json.dumps(TOOLS, ensure_ascii=False, sort_keys=True),
        "# 会社ポリシー\n" + POLICY,
        BOOTH_SPEC,
    ])

def prefix_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()

def build_prompt(case: dict, generated_at: str) -> tuple[str, str]:
    prefix = static_prefix()
    tail = "# 案件データ\n" + json.dumps(case, ensure_ascii=False, sort_keys=True) \
         + "\n# 生成時刻\n" + generated_at
    return prefix, tail

def summarize(traces: list[dict]) -> dict:
    prompt = cached = 0
    for t in traces:
        prompt += t["input_tokens"] + t.get("cache_read_input_tokens", 0) + t.get("cache_creation_input_tokens", 0)
        cached += t.get("cache_read_input_tokens", 0)
    return {"requests": len(traces), "cache_hit_rate": cached / prompt if prompt else 0.0}

# 実運用では、同じ prefix_hash が続くことをログで確認し、
# モデルを変えたらゴールデンセットの出力を採点して比較する。
```

## テスト

```bash
node --test tools/static-prefix-cache-kit.test.mjs
```
