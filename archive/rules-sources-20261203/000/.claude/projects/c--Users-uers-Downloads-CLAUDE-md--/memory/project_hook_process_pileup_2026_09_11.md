---
name: project_hook_process_pileup_2026_09_11
description: Claude Code 60s 初期化タイムアウトの真因は hook の多重起動（cost-loop→batch-run→eval-harness にロック無し）。修正は PR fix/hook-process-pileup、ミラー反映は merge 後
metadata: 
  node_type: memory
  type: project
  originSessionId: 1cb0ce91-a933-4115-ae0a-526f530b0ba3
  modified: 2026-09-11T01:00:31.921Z
---

2026-09-11、Claude Code (VSCode) が `Subprocess initialization did not complete within 60000ms` で起動不能。実測: Node 130 本・約 17GB（batch-run.mjs 56 + eval-harness.mjs 56、最大 2.7GB）。

**真因**: OrgiastAutoSession（毎日 00:30）の多数セッション × SessionStart hook `cost-loop.mjs` が `batch-run.mjs` を detached 起動 × batch-run が `eval-harness.mjs --all` を子起動。多重起動ロックがどこにも無かった。副因: stdin を EOF まで読む hook（`post-prompt.ps1` の `Read-StdinUtf8`、`.mjs` 群）が stdin 未クローズで永久残留。引き継ぎメモの「PreToolUse hook のゾンビ化が主因」は誤りだった（それは 1MB 級の小物）。

**修正**: 単一インスタンスロック `tools/lib/single-instance.mjs`（`~/.claude/locks/<name>.lock`、6h stale）、cost-loop 6h スロットル、stdin hook 24 本に 4 秒自己終了ガード、register-hooks で timeout 収束。ブランチ `fix/hook-process-pileup`（commit 1f320c4）を PR 化。ローカル settings.json は timeout 9 件を直接補完済み（バックアップ `settings.json.bak-20260911-pileup`）。

**How to apply**:
- 「Node が大量常駐」は必ず `Get-CimInstance Win32_Process` でコマンドラインと親 PID を見る。hook の settings 定義だけ眺めて原因を推測しない。
- 無人で fire-and-forget する処理には必ず [[feedback_single_instance_lock_for_detached_jobs]] のロックを入れる。
- 関連: [[project_orgiast_main_is_hard_reset_mirror]]
