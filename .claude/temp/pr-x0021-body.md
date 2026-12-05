## 概要
**AIニュース提案 X-0021**: Anthropic Prompt Caching の TTL は開始時に設定した値が有効で、途中でのモデル切替や TTL 変更はキャッシュを全損する。本PRは「最初から1時間TTL、途中切替しない」のルール文書と検証ゲートを導入する。

## 変更内容

### 新規ファイル
| ファイル | 内容 |
|---------|------|
| `rules/session-ttl-integrity.md` | セッションTTL・モデル整合性ルール（5ルール） |
| `tools/session-ttl-integrity-gate.mjs` | セッションJSONLからのモデル切替・TTL変更検出ゲート |
| `tools/session-ttl-integrity-gate.test.mjs` | テストスイート（全54テスト） |
| `outputs/X-0021/implementation-report.md` | 実装レポート |

### 変更ファイル
| ファイル | 内容 |
|---------|------|
| `docs/ai-news-x0021-apply-record.md` | 実装記録を追記 |

### ゲートの検出機能
- 同一セッション内でのモデル切替（例: Sonnet → Opus）を JSONL ログから検出
- 同一セッション内での TTL 変更（例: 300秒 → 3600秒）を検出
- 開始時の TTL 設定が期待値以上かを検証

### 検証
- `node --test tools/session-ttl-integrity-gate.test.mjs` → ✅ 54/54 pass

Co-Authored-By: Claude Code <noreply@anthropic.com>

🤖 Generated with [Claude Code](https://claude.com/claude-code)