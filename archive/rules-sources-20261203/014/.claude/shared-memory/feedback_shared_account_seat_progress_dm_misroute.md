---
name: feedback-shared-account-seat-progress-dm-misroute
description: 共用アカウント(seisaku-team@ 等)の席の進捗DMは宛先がPCローカルの orgiast-discord-user-id.txt に落ち、別人(佐藤優奈さん)に誤配する。fleet-pc-map に notifyDiscordId を明示して固定する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3577c936-4e14-4880-9268-994f244e6f72
  modified: 2026-11-04T01:39:38.564Z
---

2026-11-04、TETSUKO 作業の席 DESKTOP-BDOAK99（Claude Code は seisaku-team@）の「【DESKTOP-BDOAK99 の自動進行】」DM が佐藤優奈さん（1423319951980232744）に届いていた。宛先解決（tools/notify-owner.mjs resolveOwnerDiscordId）は ①台帳の notifyDiscordId ②Discord 名簿のメール一致 ③台帳の discordId ④ローカル orgiast-discord-user-id.txt の順。名簿はメール0件なので共用席は④に落ち、誰かが登録した ID に全員分の作業が届く。名簿にメールが無いので別人チェックも効かない。

**Why:** 共用アカウントは「人」を特定しない。全席は kim が操作している（[[feedback-kim-operates-all-seats]]）。

**How to apply:** 共用アカウントの席を fleet-pc-map.json に登録するときは、必ず notifyDiscordId=715210673642012733（kim）と notifyTo を入れる（PR #1481 で DESKTOP-BDOAK99 に適用）。PC台帳の remoteName は受信側の自己申告だけで決めない。DESKTOP-BDOAK99=作業用008 は誤りの疑いがある（kim は TETSUKO を作業用999 と回答）。
