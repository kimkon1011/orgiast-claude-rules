---
name: session_claims_ledger_filters_candidates
description: 着手中の目的は session-claims.mjs の台帳に自動で載る。候補を kim に見せる前に --filter で落とす（手で印を書く運用にしない）
metadata:
  type: project
---

並行セッションの重複着手は、`~/orgiast-claude-rules/tools/session-claims.mjs` で機械的に防ぐ（2026-09-24 導入・PR #544）。

- **台帳の正本**: `~/.claude/session-claims.jsonl`（追記専用）。`~/.claude/session-claims.json` は派生キャッシュ。
- **着手印は自動**。目的の出どころは transcript の assistant 行の `**[本セッションの目的]**` 宣言のみ。手で書く運用にしない（書き忘れた瞬間に無効になる）。
- **使い方**:
  - 候補提示の前: `node ~/orgiast-claude-rules/tools/session-claims.mjs --filter --self <id> --candidates <1行1件のファイル>` → stdout に残った候補だけを AskUserQuestion に出す
  - 閉じる時: `--release --self <id> --reason closed`（忘れると最大8時間その目的が拾えない）
  - 調査時: `--list` / `--sync --debug`（stderr に走査件数と例外が出る。無音で死んだ時はこれで切り分ける）
- しきい値 Jaccard 0.20 / 鮮度 8h は `session-claim-collision.mjs` と共有（`tools/lib/purpose-tokens.mjs`）。
- ブロックはしない。除外と警告だけ（並行作業が正当なこともある）。

**Why:** 既存の衝突検知は「目的を宣言した後」にしか鳴らず、kim に候補を見せる時点の重複を防げなかった。
実際に 2026-09-24、提示直前の候補4件のうち2件が他セッションの着手済みだった。

**How to apply:** [[feedback_claim_the_objective_before_working]] の「着手印を書く」は、この台帳に置き換わった。
セッション開始時に候補を集めたら、必ず --filter を通してから kim に見せる。
