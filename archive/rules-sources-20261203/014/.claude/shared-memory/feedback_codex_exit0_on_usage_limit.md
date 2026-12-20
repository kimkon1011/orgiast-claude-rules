---
name: feedback-codex-exit0-on-usage-limit
description: codex CLI は定額枠の上限に当たっても exit 0 で終わる。さらに「空diffなら失敗」ガードは作業ツリーが元から汚れているリポでは一度も発火しない。両方 codex-do.mjs で塞いだ（2026-09-03）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 0b422b4a-25b4-4607-8ecd-fb4b9f72a7d0
  modified: 2026-09-03T05:58:29.735Z
---

`codex exec` は **`ERROR: You've hit your usage limit.` を出しても終了コード 0** で返す。
`codex-do.mjs` はその終了コードをそのまま流すので、**呼び出し側は「実装完了」と誤読する**。
2026-09-03 に実害: mail-task-digest の実装を委譲 → ファイルは1つも作られていないのに exit 0。

**Why:** 委譲した実装が「静かに何も起きていない」まま完了報告に混ざるのが最悪。
`~/.claude/executor-usage.jsonl` にも成功として1行積まれる。

**How to apply:** `codex-do.mjs` に2つのガードを入れた（両方とも入れないと塞がらない）。
1. 出力に `usage limit` / `quota exceeded` / `not logged in` / `401` が出ていたら status を 1 にする
2. **実行前後の `git diff --stat` + `git status --porcelain` を比較**する。
   旧実装は「diff が空なら失敗」だったが、`orgiast-claude-rules` は**未コミット差分が常時38ファイル
   あるため diff が空になることが無く、ガードが一度も発火しなかった**。
   「空か」ではなく「この実行で変わったか」を見ること。

上限に当たったら復帰時刻が出力に出る（例: `try again at Sep 7th, 2026 11:27 AM`）。
その間の実装は **kimi（`llm-ask.mjs --provider kimi`・別課金プール）** へ回す。
GLM は `~/.claude/zai.env` が未設定でこのPCでは使えない。関連 [[feedback_cost_effectiveness_first]]。
