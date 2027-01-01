# X-0021 実装レポート: セッションTTL・モデル整合性ゲート

> 作成: 2026-12-04 | PR: auto/20261204-x0021-ttl-model-integrity

## 概要

AIニュース提案 [X-0021]「最初から1時間TTL、途中切替しない」のオージャスト適用ルールと検証ゲートを実装した。

## 実装したもの

### 1. ルール文書

`rules/session-ttl-integrity.md` — 5つのルールを定義:

1. **長セッションは開始時から1時間TTL** — 30分超の見積もりがあるセッションは `--ttl 3600` を開始時に指定
2. **途中でのTTL変更禁止** — 同一セッション内でキャッシュTTLを変更しない
3. **途中でのモデル切り替え禁止** — モデル切替はキャッシュ全損のため禁止
4. **案件が変わったら新スレッド** — 異なる案件の作業は新スレッドで開始
5. **新規API導入禁止** — セッション途中でAPI設定を変更しない

### 2. 検証ゲート

`tools/session-ttl-integrity-gate.mjs` — 3つの検査機能:

- **モデル切替検出**: セッションJSONLログを読み、同一セッション内でモデルが変更されたかを検出
- **TTL変更検出**: 同一セッション内でTTL設定が変更されたかを検出
- **TTL検証**: 設定されたTTLが期待値以上かを検証

#### CLI 使用方法
```bash
# セッションログを検査
node tools/session-ttl-integrity-gate.mjs --session-log <path-to-jsonl>

# TTL値を単体検証
node tools/session-ttl-integrity-gate.mjs --check-ttl 3600 --expected-min 3600

# JSON出力
node tools/session-ttl-integrity-gate.mjs --session-log <path> --json
```

### 3. テストスイート

`tools/session-ttl-integrity-gate.test.mjs` — 54テスト、全件パス確認済み。

## テスト結果

```
ℹ tests 54
ℹ pass 54
ℹ fail 0
```

| カテゴリ | テスト数 | 内容 |
|---------|---------|------|
| normalizeModel | 9 | Opus/Sonnet/Haiku/Fable/DeepSeek/Gemini/その他/空 |
| extractModel | 5 | 各種フィールドからのモデル抽出 |
| extractTtlInfo | 6 | TTLフィールドの抽出 |
| extractTimestamp | 5 | タイムスタンプ抽出 |
| detectModelSwitches | 5 | 切替検出ロジック |
| detectTtlChanges | 3 | TTL変更検出 |
| validateTtl | 5 | TTL検証ロジック |
| inspectSessionLog | 5 | 統合検査 |
| readJsonl | 3 | JSONL読み込み |
| main CLI | 7 | CLI引数パース |
| GATE_CONTRACT | 1 | コントラクト定義 |

## 既存のX-0021成果との関係

| 既存文書 | 内容 | 本PRでの関係 |
|---------|------|------------|
| `docs/ai-news-x0021-effort-haiku-subagent-costs.md` | effort調整・Haikuサブエージェントコストモデル | 補完（コスト削減戦略の別側面） |
| `docs/ai-news-x0021-claude-code-enhance-repos.md` | claude-mem・skills CLI評価 | 補完（セッション間コンテキスト継承） |
| `docs/ai-news-x0021-apply-record.md` | Explore Haiku設定・コスト測定 | 本PRで更新 |
| `outputs/X-0021/session-cost-measurement.md` | 7日間コスト実測 | 独立（実測データ） |

## 検証

- `node --test tools/session-ttl-integrity-gate.test.mjs` → ✅ 54/54 pass
- `node tools/session-ttl-integrity-gate.mjs --check-ttl 3600` → ✅ 適切
- `node tools/session-ttl-integrity-gate.mjs --check-ttl 30` → ❌ 短すぎ（exit 1）