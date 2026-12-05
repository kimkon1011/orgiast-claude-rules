---
name: feedback-fleet-mail-prompt-runs-readonly-no-shell
description: fleet-mail の --kind prompt は fleet-task-runner の runReadOnlyTask(readOnly:true) で走るため Bash/PowerShell が無い。「コマンドを実行して結果を返信」型の依頼は必ず失敗する。実行が要るなら --exec claude(--exec-cwd 必須・ハブのみ) か --exec codex
metadata:
  node_type: memory
  type: feedback
  modified: 2026-11-03T00:00:00.000Z
---

# fleet-mail の prompt は読み取り専用セッションで走る（シェル無し）

2026-11-02 実測。C0039（阡周会イルミネーション）を作業用008（DESKTOP-BDOAK99）へ引き継ぐため
`fleet-mail --kind prompt` で「`case-handoff.mjs resume` を実行し自己点検 (a)〜(e) を返信せよ」と送ったところ、
返信は「このセッションでは Bash や PowerShell など、コマンドを実行するツールが無効でした。手順2〜5は未着手」だった。

**根因（コード）**: `tools/fleet-mail.mjs` の prompt 実行は `tools/fleet-task-runner.mjs` の
`runReadOnlyTask()` → `runPrompt({ readOnly: true })`。プロンプト先頭にも
「ファイル変更や外部送信が要る内容は実行せず、必要な理由と手順を回答に書いてください」が付く。
`allowedReadonlyPrompt` に当たる定型（fleet-selfcheck）だけが固定実装で実行される。

**How to apply:**
- **`--kind prompt` にコマンド実行・ファイル変更・送信を期待しない。** 期待してよいのは「読んで答える」だけ。
- 実行させたいときは `--exec codex`（cwd 任意）か hub からの `--exec claude --exec-cwd <相手PCに実在するパス>`。
  `--exec claude` は `mail.from === FLEET_HUB` のときだけ実行され、cwd が無いと `bad-cwd` で即失敗する。
- **相手PCの実パスを知らないまま `--exec claude` を撃たない**（推測 cwd は確実に失敗する）。先に読み取り専用 prompt で
  自分の home / リポジトリパス / `fleet-agent-optin.json` の中身を報告させる。
- 送信結果の判定は `fleet-mail --sent-status <id>` の deliveredAt/seenAt/resultAt と
  `fleet-chase/ledger.json` の `items['outbound-<id>'].status`（blocked なら evidence.detail に理由）。
  evidence.detail は 200 文字で切られるので、全文は相手の返信メール側で読む。

関連: [[feedback-fleet-handoff-chase-and-blocked-prompt]] [[feedback-cross-seat-handoff-use-fleet-self-report]]
