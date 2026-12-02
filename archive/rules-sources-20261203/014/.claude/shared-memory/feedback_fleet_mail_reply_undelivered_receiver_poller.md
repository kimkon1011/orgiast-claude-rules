---
name: feedback_fleet_mail_reply_undelivered_receiver_poller
description: "fleet-mail の「返事が来ない」は送信側ではなく受信側の受信タスク停止が原因になり得る。server の返信は to:<相手> status:new のまま24hで消える。判定は mail-get で deliveredAt を見る。ヘッドレス周回が [判断依頼] に答えてはいけない（2026-10-10 cr-PC 事故）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6eb8991e-3451-4266-bac4-b794cfc05aa9
  modified: 2026-10-10T04:55:16.332Z
---

**事故（2026-10-10）**: cr-PC → kim-PC の note 4通に kim-PC は返信済み（server 上 `status: done`、返信メッセージ `mail-reply-<digest>` は `to: cr-PC, status: new`）。しかし cr-PC の受信タスク `OrgiastFleetMail` が動いておらず `deliveredAt` が空のまま。cr-PC の Claude は「kim-PC から返事が来ない」と報告し、kim が気付くまで止まった。返信の `expiresAt` は +24h なので、受信が1日止まると返信は消える。

さらに kim-PC の autopilot ヘッドレス周回が `[判断依頼]` 2通に「A で進めます」と kim の判断を代行して返信していた（kim 本人の判断ではない）。

**Why**: 「返事が来ない」は送信側の失敗に見えるが、fleet-mail は server（fleet シート GAS）経由の非同期配達で、受信側の poll が止まっていれば永遠に届かない。送信側・受信側どちらにも「未配達」を見せる仕組みが無かった。

**How to apply**:
- 「返事が来ない」と言われたら、まず server 側を `mail-get` で照会する（scratchpad `fleet-check.mjs` の型: 返信 id = `'mail-reply-' + sha256(original.id + '\n' + from).slice(0,16)`）。`status: new` かつ `deliveredAt` 空 = **受信側の poller 停止**。送信側に `schtasks /Query /TN OrgiastFleetMail` と `fleet-mail.mjs --poll` の手動実行を伝える。
- 急ぎの回答は fleet-mail に加えて Discord `#claude-code`（1508437329247862794）にも投稿する（相手の Claude が読める二経路）。
- `--reply` は同じ (原本, from) に対して**最初の1回しか新メッセージを作らない**（GAS `replyFleetMail` の固定 id）。受領確認を先に返したら、本回答は `--send --to <相手> --kind note` で新規に送る。
- `[判断依頼]` はヘッドレス（autopilot / auto-session / prompt 実行）が答えない。pending-decisions へ登録し、kim がセッションで決めた後に人の判断として送る。
- 恒久対策 = orgiast-claude-rules **PR #694（2026-10-10 マージ、153 テスト pass）**: hook が自分で受信（`pollOnce`）／受信タスク自己修復（`register-fleet-mail.mjs --ensure`）／毎時ウォッチドッグ `fleet-mail-watchdog.mjs`（`fleet-sheet.env` に `FLEET_MAIL_WATCHDOG=1` の PC だけ登録）／返信 TTL 72h と再返信の新メッセージ化（Mail.gs、clasp push 要）／`--sent-status <id>`／判断依頼の受領確認と ヘッドレス代行禁止。各PCへは `setup --converge` と日次 sync で配る。Codex cooldown 中だったので cheap-code(GLM) が実装した。
- kim-PC への反映（2026-10-10 実測）: `orgiast-main` は 292 パス dirty・39 コミット遅れで `sync-orgiast-main.ps1` が DIRTY_WORKTREE_SKIP。**hook が参照している `C:\Users\uers\.claude\nightly-repo` は clean な clone**なので、そこを `git pull --ff-only origin main`（stale な `.git/index.lock` は git プロセス不在を確認して削除）→ `node nightly-repo/tools/setup.mjs --converge` で `OrgiastFleetMailWatchdog`（毎時）が登録できた。Mail.gs は `gas-overlay-push.mjs --project <一時dir> --files Mail.js --deploy-webapp` で本番反映し、テスト note への返信で expiresAt = +72h と 2回目返信の新メッセージ化を実測。

関連: [[project_sales_booth_handover_to_nishi]] [[project_fleet_agent_registration_gap]] [[feedback_codex_sandbox_readonly_outside_workdir]]
