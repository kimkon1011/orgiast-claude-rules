---
name: project-fleet-chase-group-dm-post-blocked-by-no-external-send
description: 他PCの「既存グループDMへ投稿して」依頼は fleet-chase の外部送信禁止と衝突し、毎回 kim の判断待ちになる
metadata:
  node_type: memory
  type: project
  originSessionId: cec1d05d-ea37-48f8-b813-993b00756a8c
  modified: 2026-10-30T01:56:24.503Z
---

nishi-PC・作業用011 などから、discord-group-dm-request.mjs 経由で「澤田武さんが入っているグループDM（候補名『倉庫澤田さん×プロデューサー社員』）へ本文を投稿して」という依頼が kim-PC に届く。fleet-chase のラッパーは「外部送信は行わない」を条件にしているため、実行はできず pending-decisions 登録になる（2026-10-27 mail-1792994615482、2026-10-29 mail-1793233552851 → 決定ID 20261029023242495-001）。

kim-PC の claude.ai Discord コネクタには DISCORD_USER_TOKEN が設定されていない。このため list_dms/read_dm は失敗し、グループDMのチャンネルID は取れない（2026-10-29 実測）。投稿経路は discord-read-window.ps1 と discord-post.ps1（UI 自動操作）しかない。

2026-10-30 に同じメールが再ディスパッチされた（status=done・決定は batched）。`--reply` は返信済みとして拒否され、`--force` で現状と期限切れ（本文の「本日中」は 10/29）を1回だけ再送した。判断の再登録はしていない。

**Why:** 社内連絡の規約（既存グループDM→kim-PC）と fleet-chase の安全条件がぶつかっている。依頼元はグループDMへの投稿を前提に、Bot DM だけ先に送ってくる。
**How to apply:** 同じ依頼が来たら、調べ直さずにすぐ決定を登録して返信する。同じ ID の決定がすでにあれば、それを使う。kim が「グループDM投稿は fleet-chase でも可」と恒久的に許可したら、このメモを更新し、ラッパーの条件変更は setup --converge 経由で入れる。関連: [[project-fleet-chase-redispatches-decided-expired-mail]]
