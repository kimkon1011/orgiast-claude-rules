---
name: feedback-codex-fallback-qwen-cannot-run-shell
description: 【2026-10-12 修正済み PR #729/#731】codex-do のフォールバックがシェル実行不可だった2件。qwen は --exclude-tools run_shell_command で実行ツールごと消え（除外を削除）、gemini-cli は --approval-mode auto_edit で非対話時にシェル不可（yolo へ変更）。検証は予測不能な乱数トークンをシェルで生成させる方式が確実
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9b97046c-1d2d-4810-add9-b30a07efa50c
  modified: 2026-10-11T16:33:03.342Z
---

2026-10-10 実測: Codex が usage_limit（10/14 まで）で `codex-do.mjs` が deepseek フォールバックに回った結果、
`Warning: Tool "run_shell_command" requires user approval but cannot execute in non-interactive mode. ... use the -y flag`
が出て **テスト・git・vsce を一度も実行できず**、それでもファイル編集だけは行い（共有チェックアウトの拡張 9 ファイルを未検証のまま書き換え）、`tool-call budget of 80 exceeded` で exit 55。

**Why:** cheap-code 側が qwen CLI を `-y`（YOLO）無しで起動しているため、実装レーンとして機能しない。しかも `--cwd` に渡したツリーを汚す。

**How to apply:**
- Codex クールダウン中に実装が要るときは、`node tools/lane-doctor.mjs` と `node tools/codex-do.mjs --prompt-file … --no-fallback` を監督側で先に 1 回ずつ通す（hook が「codex-do を試した」記録を要求する）→ その後 `Agent(model:"sonnet")` に実装を渡す。`--no-fallback` を付けないと deepseek が走って作業ツリーを汚す。
- 委譲先の cwd は共有チェックアウトではなく scratchpad の clone にする（[[feedback-concurrent-sessions-share-worktree]] #7）。
- lane-guard hook は **ターン内の直叩き回数**（Bash/PowerShell 合算、サブエージェント含む）で遮断する。長い工程はサブエージェントに「hook 拒否で止まったら報告」と書き、監督は次ターンで続きを `SendMessage` で再開させる。
- **2026-10-12 修正済み（PR #729 / commit 7a2658e）**: 原因は `-y` の欠落ではなく、`buildQwenArgs()` が
  `-y` と併せて `--exclude-tools run_shell_command` を渡し **シェル実行ツールごと消していた**こと
  （2026-09-05 の #243 が Gemini の `auto_edit` 相当を意図して入れたもの）。
  実測: 除外あり=「shell 実行ツールが無い」と回答し `echo` 1つ実行不可 / `-y` のみ=`node --test` を実行し
  pass/fail 付き生出力を返す。テストは `node --test tools/codex-do.test.mjs`（155 tests / 154 pass）。
- **cheap-code 経路（`claude -p`）は元からシェル実行可**（2026-10-12 実測: `CHEAP_OK_55221`）。
  親機の settings.json が bypassPermissions なので `-p` でも Bash が通る。ここを直す必要は無い。
- **2026-10-12 修正済み（PR #731 / commit 931d877）**: `buildGeminiArgs` の `--approval-mode auto_edit` も
  同じ実害と**実測で確定**。auto_edit は編集ツールのみ自動承認で、非対話ではシェル実行ツールが使えず
  モデルが「I do not have access to a shell or terminal tool in this environment」と回答し `echo` 1つ不可。
  `yolo`（全ツール自動承認）へ変更。実測: auto_edit=シェル不可 / yolo=`node -e` の乱数トークンを返し実行可。
- **検証は「予測不能トークン」方式で行う**: プロンプトに marker 文字列を書くとモデルのエコーでも
  成功に見えてしまう（実際に一度誤判定した）。`node -e "console.log('SHELLREAL_'+require('crypto').randomBytes(6).toString('hex'))"` を
  シェルで走らせ、返った 12桁 hex を照合するのが確実。
- Codex クールダウン記録があっても codex-do が `executor=codex` を選ぶことがある（2026-10-12 実測）。
  フォールバックの end-to-end は export 済み関数（buildQwenArgs/buildQwenEnv）を同一引数・同一 env で
  直接 spawn して検証すると速くて確実。関連 [[project-mobile-sessions-vscode-tabs]]
