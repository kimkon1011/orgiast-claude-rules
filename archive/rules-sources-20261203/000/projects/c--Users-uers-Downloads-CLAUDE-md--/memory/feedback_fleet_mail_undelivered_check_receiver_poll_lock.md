---
name: feedback_fleet_mail_undelivered_check_receiver_poll_lock
description: fleet-mail「届いていません」通知は受信側PCの poll がロックを握ったまま固まっているのが典型。診断順と即時復旧手順
metadata:
  node_type: memory
  type: feedback
  originSessionId: 53e6fdb3-4568-4086-9a7e-a290d329e6f0
  modified: 2026-11-11T23:33:58.838Z
  count: 2
---

watchdog の「別のパソコン（X）へ送った連絡が届いていません」は、宛先 X 側の `fleet-mail --poll` が固まって
`~/.claude/fleet-mail.lock` を握り続け、2分毎の後続 poll が全部「別の受信処理が実行中」でスキップされるのが典型（2026-10-27 kim-PC で80分・48分の2件。通信もCPUも無い await 固着）。

**Why:** heartbeat がロック mtime を更新し続けるので LOCK_MS(10分) の stale 回収が効かない。タスクの ExecutionTimeLimit は wscript→powershell→node の孫 node を殺さない。

**How to apply:**
1. `node <repo>/tools/fleet-mail.mjs --sent-status <mail-id>` で `status: new`（未配達）を確認。宛先ラベルは各PCの `~/.claude/cost-reporter.env` の REPORTER_LABEL（kim-PC = DESKTOP-2D0R4LI）
2. 宛先PCで `fleet-mail.lock` の pid と起動時刻を見る。長時間なら **その PID だけ** Stop-Process（名前一致 kill 禁止）→ `--poll --no-exec` を手動1回 → `--sent-status` で delivered を確認
3. `~/.claude/fleet-mail-poll-timing.jsonl`（#1219 以降）で工程別時間、`outcome: hard-deadline` 行の `stuckIn`（#1220 以降）で固着工程が分かる
4. `nightly-repo/.git/index.lock` の残骸があるとツール自動更新が止まり修正が届かない。git が index を触っていないことを確認して削除
- 恒久対策: PR #1219（受信前90秒・付帯8分の予算、heartbeat 20分上限、計測ログ）、PR #1220（--poll 15分で強制打ち切り）
- inspector での採取は 9229 が wrangler に取られていると不可

**2026-11-12 再発（kim-PC、11/11 22:01 から停止）で増えた型:**
- 固着 poll（PID 10984、5.5時間）に加え、`timing.requests[].outcome=timeout` で `elapsedMs > timeoutMs` なら **GAS の応答時間がクライアントの上限を超えている**（実測 GAS 約80〜104秒 vs 上限60秒）。mail-poll の timeout は再試行しないため永久に失敗する → PR #1930 で 180秒。
- `受信前処理を次回へ延期` が続くなら seen/ack の滞留（1,761件）が予算を食っている → PR #1924 で受信を先に実行。
- 手動 poll の ok は自動実行の ok の証拠にならない（タイムアウトの経路が違う）。必ず `runtime.source=scheduled-bootstrap` の行で判定する。
- 「受信が X 日から停止」という申告でも、まず `fleet-mail-received.jsonl` の最終行時刻と `.fleet-mail-last-poll.json` を実測する（今回は申告 11/02、実際は 11/11 22:01 から）。

関連: [[feedback_never_pkill_shared_codex_processes]]
