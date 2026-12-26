---
name: project-fleet-inbox-orphan-reclaim-dir-blocks-lock
description: fleet-mail --reply が「ロック競合=1」で恒久失敗するのは、残った空の .lock.reclaim ディレクトリが古いロックの回収を止めているため
metadata:
  node_type: memory
  type: project
  originSessionId: 825104c3-f009-45bb-97e8-dcb06b386604
  modified: 2026-11-05T21:51:59.094Z
---

2026-10-22 実測: `~/.claude/fleet-inbox/<id>.json.lock` と空の `<id>.json.lock.reclaim/`（どちらも32時間前のもの）が残っていて、`fleet-mail --reply` が何度やっても `ロック競合=1`（exit 6）になった。updateInbox は回収ディレクトリを mkdir できたときだけ古いロックを消すので、回収ディレクトリが孤立して残ると古いロックが永久に回収されない。

**Why:** 再試行しても直らない。言い換え再試行は時間の無駄になる。
**How to apply:** ロック競合が続いたら `ls -la --time-style=full-iso ~/.claude/fleet-inbox/ | grep <id>` で確認し、.reclaim が古い（10分以上前）ときだけ `rmdir` する。その後のメールは expired になっていることが多い → [[project-fleet-mail-reply-to-expired-mail-use-send-note]]（`--send --kind note` には `--why` が必須）。根本対策（tools/fleet-mail.mjs で古い .reclaim も回収する）はまだ入っていない。
別物の見分け方（2026-11-06 実測）: `fleet-mail: busy` / `hub不達: timeout` は GAS ハブ側のロック競合（SERVER_BUSY、送信されていない）で、ローカルの .reclaim とは関係がない。数分空けて同じ `--reply` を1回再実行すれば通った（3回目で「返信済み」）。
