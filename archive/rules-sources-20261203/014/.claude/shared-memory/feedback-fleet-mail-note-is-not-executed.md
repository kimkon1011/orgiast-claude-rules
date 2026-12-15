---
status: PROMOTE
count: 4
name: feedback-fleet-mail-note-is-not-executed
description: 他PCに読み取り・作業をさせる fleet-mail は --kind prompt で送る。note は表示だけで受信PCの無人 poll では実行されず期限切れまで status=new のまま
metadata:
  node_type: memory
  type: feedback
  originSessionId: 96005bd5-2760-4c0f-af4e-dc8164a92c60
  modified: 2026-11-10T10:32:06.514Z
---

fleet-mail で他PC（例: 管理者-PC の Discord DM 読み取り）に作業させる照会は `--kind prompt`（why 先頭 `[作業依頼]`、管理者-PC 専用資源なら `--管理者-pc-only-resource "<理由>"`）で送る。`--kind note` は「表示のみで実行されません」（fleet-mail.mjs の検証文）。

**Why:** 2026-11-09 に古川さん報酬DMの読み取り照会を note で送り、管理者-PC は poll していたのに 25時間 status=new・deliveredAt なしのまま期限切れ寸前になった（11/10 19:30 に原因判明、prompt で再送 mail-1794306662889-d909e4ee）。

**How to apply:** 返信が要る照会は prompt。送信後は `auto-progress-fleet-mail-check.mjs --mail <id>` を台帳 check に登録する（自作 grep は誤判定する: [[feedback-progress-report-without-asking]] ⑳補）。

## 索引の要約
- 11/09 note 送信で25時間未着
