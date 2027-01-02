---
name: feedback-register-hooks-needs-orgiast-repo
description: tools/register-hooks.mjs は既定で ~/orgiast-claude-rules を repo とみなし、そこに無い新 hook は「変更なし」で静かにスキップする。この PC の hook 実体は C:\Users\uers\orgiast-main なので ORGIAST_REPO を指定して実行する。2026-09-11
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4ef624d7-ef62-40b2-ab72-faab073aab0b
  modified: 2026-09-10T23:49:24.481Z
---

# register-hooks.mjs は ORGIAST_REPO を指定しないと新 hook を静かに落とす

**事象（2026-09-11）**: internal-recipient-gmail-guard を `tools/register-hooks.mjs` に追加して実行 → 「settings.json(変更なし)」。settings.json に登録されず、grep 0 件。
**原因**: `const repo = process.env.ORGIAST_REPO || path.join(home, 'orgiast-claude-rules')`。`add()` は「repo/tools に実ファイルが無ければ登録しない」（同期遅れ PC で ENOENT を出さない安全策）。この PC には 3 クローンがあり（`Downloads/orgiast-claude-rules` = 作業用、`~/orgiast-claude-rules` = 配布既定、`~/orgiast-main` = hook 実体・Stop runner 本体）、新ファイルは orgiast-main にしか無かった。

**How to apply:**
- この PC で hook を登録するときは `ORGIAST_REPO="C:\Users\uers\orgiast-main" node tools/register-hooks.mjs`。
- 実行後は必ず `grep -c <hook名> ~/.claude/settings.json` で 1 以上を確認（「変更なし」は成功ではなく「見つからなかった」の可能性がある）。
- Codex は WSL からだと settings.json と .git に書けない（read-only）。settings 登録と commit は監督側で行う前提で委譲する。

関連: [[feedback-untracked-tool-breaks-nightly]] [[feedback-execute-verify-before-done]]

## 追記 2026-09-14: 「SessionStart の converge が自動で登録してくれる」は誤り（setup.mjs は register-hooks を呼んでいない）

`tools/setup.mjs` を grep しても `register-hooks` は **0件**（実測）。つまり**誰かが明示的に `register-hooks.mjs` を実行しない限り、新しい hook は永久に settings.json に入らない**。
PR #402 で main に入った `tools/hook-budget-check.mjs` が、マージ翌朝のセッションでも `grep -c hook-budget-check ~/.claude/settings.json` = **0** のまま＝**機能が存在するのに一度も動いていなかった**（引き継ぎ票の「--converge で自動登録される」は前提から誤り）。

併せて、既定 repo が stale な `~/orgiast-claude-rules` である件は以前のまま。**この2つが重なると「無言で無効」が完成する**（ファイルが無い → add() が false → 出力は `settings.json(変更なし)` としか出ない）。

**How to apply:**
- 新 hook を main に入れたら、次のセッションで必ず `ORGIAST_REPO="C:\Users\uers\orgiast-main" node tools/register-hooks.mjs` を**自分で実行**し、`grep -c <hook名> ~/.claude/settings.json` が 1 以上を確認する（「自動で入るはず」で待たない）。
- 併せて、`timeout` は**セッション中の競合込み**で見積もる。単体実行 2.9s のフックが SessionStart 中は 7.0s になり、timeout 5s で kill されていた（`hook-budget-check.mjs --json` の `truncated` で検出）。重いフックは timeout 15s 以上を既定にする。
