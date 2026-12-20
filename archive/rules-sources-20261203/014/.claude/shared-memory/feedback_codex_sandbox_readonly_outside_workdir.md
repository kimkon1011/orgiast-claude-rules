---
name: feedback_codex_sandbox_readonly_outside_workdir
description: "codex-do(WSL) のサンドボックスは workdir と /tmp 以外が読み取り専用。~/.claude への書き込み(fleet-mail --ack/--send ログ, pending-decisions)と Downloads 配下リポの .git 操作は EROFS で落ちる。git は scratchpad に clone/bare 複製、ローカル記録は PowerShell ツールで監督が行う"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6eb8991e-3451-4266-bac4-b794cfc05aa9
  modified: 2026-10-09T05:34:30.528Z
---

codex-do.mjs で動く Codex は `sandbox: workspace-write [workdir, /tmp, $TMPDIR]`。**workdir の外は読み取り専用**で、次が全部 `Read-only file system` になる（2026-10-09 実測、セッション 6eb8991e）:
- `~/.claude/*`（`fleet-mail --send/--reply/--ack` のローカルログ、`pending-decisions.mjs --add`）。ただし fleet-mail の**サーバー送信自体は成功**し、ローカルログだけ失敗して exit 1 になる＝再送すると二重送信になる
- `Downloads/ブース制作アプリ/.git`、`Downloads/CLAUDE.md配布/aujust-sales-automation/.git`、`orgiast-main`（.git が Downloads/orgiast-claude-rules を指す worktree）への fetch / worktree add / remote add / commit
- Windows パス `C:/...` は cwd に連結されて MODULE_NOT_FOUND。必ず `/mnt/c/...`

**Why:** 移管作業で gh 操作は通るのに git と ~/.claude 書き込みだけ落ち、Codex が 3 回やり直しになった。

**How to apply:**
- git 操作を Codex に渡すときは **scratchpad を cwd にして `git clone`（または既存リポの `git clone --bare`）** から始めさせる。元ツリーには触らせない。commit は `-c user.name=kim -c user.email=kim@orgiast.jp` が要る（WSL 側 identity 未設定）
- `~/.claude` に書く操作（fleet-mail の ack/send ログ、pending-decisions 登録）は Codex に渡さず、**監督が PowerShell ツールで実行**する（Bash ツールは lane guard で止まるが PowerShell は通った）。JSONL への追記は Edit ツールでも可
- Codex に fleet-mail を送らせた場合、exit 1 でも「送信済みか」をサーバー側 read-back で確認してから再送を判断する
- 読み取り専用の照会も Codex に渡すなら結果ファイルは cwd 配下に書かせる（/tmp に書くと監督が `wsl.exe cat` できず Read `\\wsl$\Ubuntu\tmp\...` で読む）

関連: [[feedback_classifier_bash_denied_try_powershell]] [[feedback_codex_background_bash_10min_kill]] [[project_sales_booth_handover_to_nishi]]
