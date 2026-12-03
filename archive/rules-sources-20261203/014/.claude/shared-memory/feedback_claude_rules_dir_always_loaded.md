---
name: feedback-claude-rules-dir-always-loaded
description: "~/.claude/rules/*.md は paths: フロントマターが無いと全リクエストに無条件ロードされる。長文を置くと毎回課金される"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b67dd630-58ee-46e5-803c-8ec520ecb6f5
  modified: 2026-08-26T04:31:31.508Z
---

`~/.claude/rules/*.md` は **`paths:` フロントマターが無いと、全プロジェクト・全リクエストに無条件でロードされる**。長文をここに置くと、そのトークンが毎リクエスト静的プレフィクスに乗る。

実測（2026-08-26 / Anthropic `count_tokens` API）:

| 対象 | tok/req |
|---|---|
| `~/.claude/CLAUDE.md`（索引・圧縮版） | 6,007 |
| `~/.claude/rules/orgiast-onboarding.md`（配布ルール全文 66KB） | **23,288** |
| `~/.claude/rules/gas.md`（`paths:` あり＝スコープ済み） | 0（該当ファイルを触った時だけ） |

**Why:** 配布ルール全文を `rules/` に置いていたため、全社の全PCが毎リクエスト 23,288 tok を払っていた。判断基準は CLAUDE.md 側の索引に要約済みで、常時ロードする必要はなかった。

**How to apply:**
- `rules/` に置くのは「特定のファイル種別を触る時だけ効くルール」に限り、必ず `paths:` を付ける（`gas.md` が手本）。
- 全文・リファレンス・長い手順書は `rules/` の外（例 `~/.claude/orgiast-onboarding.md`）に置き、CLAUDE.md の索引から「自動ロードされない。判断に迷ったら Read で該当節を読む」と誘導する。
- 常時ロード量を測るときは transcript の `usage` 合算より `count_tokens` API のほうが確実（ファイル単位で切り分けられる）。
- 配布物なら、旧パスの後始末を配布ツール側に入れて全PCが自己修復するようにする。**削除ではなく移動**にすること（日次ガードで次の同期まで最大20時間、全文がローカルから消える窓ができる）。実装: `orgiast-claude-rules/tools/onboarding-sync.mjs`（[PR #51](https://github.com/kimkon1011/orgiast-claude-rules/pull/51)）。

関連: [[feedback_cost_is_input_context_not_output]] / [[feedback_distributed_script_cache_and_versioning]] / [[project_cost_work_loop]]

## 索引の要約
- 配布ルール全文で23,288tok/req。長文はrules/の外へ
