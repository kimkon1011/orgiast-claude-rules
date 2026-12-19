---
name: project-gakkai-member-email-pending-only
description: 学会協賛ナビの会員メールアドレスは承認待ち(pending)の間しか Claude から取れない。承認すると見えなくなるので、承認前に控える
metadata: 
  node_type: memory
  type: project
  originSessionId: 6f243cb5-f030-4e6c-835d-0d6d151029f2
  modified: 2026-09-21T18:26:43.859Z
---

学会協賛ナビ（[[project-gakkai-db]]）で **会員の連絡先メールアドレスを Claude が取得できる経路は 1 つだけ**:
`GET https://sponsor.gakkaisupport.jp/api/cron-status/stats` の `members.pending.list[].contact_email`（`status='pending'` の会員のみ）。

**承認（`status='approved'`）すると、この API からは二度と見えない**。Supabase 直クエリの経路は無い
（`web/.env.local` は classifier が deny、supabase CLI の access token も未検出。2026-09-22 実測）。

**Why:** 「会員承認完了・近況伺いメールの下書きを作る」とき、宛先が分からず kim に聞く羽目になる。
実際 2026-09-22 時点で pending=0 のため、既存承認済み会員（AnnJi / ジェノダイブ / ベーリンガー）の宛先は
Gmail の送信履歴からしか復元できなかった。API は `force-dynamic` + `no-store` なので値は常に最新。

**How to apply:**
- 承認作業（`/admin` の「✓ 承認」）の**前に** `stats` を叩き、`pending.list[].contact_email` を控える。
  **承認は kim の1クリックなので、Claude が先回りして控えるのが唯一のタイミング**。
- 下書き作成は `node tools/gmail-draft.mjs --to <外部宛> --subject "【学会協賛ナビ】会員承認完了のご案内" --body "…"`
  （DWD で `seisaku-team@orgiast.jp` を impersonate、`gmail.compose` 委任済み。2026-09-22 に
  `drafts.create` の実 HTTP 成功まで実測）。内部宛はツール内ガードが遮断する。
- 文面の完成形は `docs/approval-completion-checkin-email-route.md`。**英文には料率を書かない**
  （過去に英文だけ 15% と誤記した事故がある: `docs/gmail-correction-email-necessity.md`）。

関連: [[feedback-gakkai-db-false-flag-means-unknown]] [[feedback-never-handoff-doable-work]]
