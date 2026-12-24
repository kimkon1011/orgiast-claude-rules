---
status: PROMOTE
count: 3
name: feedback-fleet-mail-codex-refuses-sync
description: fleet-mail --exec codex で onboarding-sync を実行させると「外部送信禁止」を理由に未実行で返る。本文で「sync 実行は承認済み・送信ではない」と明示しないと反映されない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 421fc62e-58e4-438e-877b-7d54883c15c5
  modified: 2026-10-18T16:13:40.773Z
---

2026-10-19 実測（作業用011 → 管理者-PC / mail-1792339162255-a4bdf0b4）。`--exec codex` の依頼本文に
「外部への送信禁止」と書くと、Codex は `onboarding-sync.mjs` の中に POST・Discord 送信の記述があることを理由に
**スクリプトを実行せず**「SYNC_EXIT=未実行」と返す。そのため LINE=NO のPCに「NO なら sync して」とだけ書いた便では
ルールが反映されず、再確認しても NO のままになる（同じPCへ2便とも NO で返った）。

**Why:** ルール配布の修復は「外部送信の禁止」と両立するが、Codex はスクリプトの静的な記述だけを見て危険側に倒す。
除外を書かないと、修復依頼そのものが空振りして「直したのに直らない」になる。
**How to apply:** 修復便の本文に「`onboarding-sync.mjs` は GitHub から配布物を取得してローカルを更新するだけで
人への送信はしない。この実行は明示的に承認する。Discord/メール/SNS への送信と `discord-dm.mjs` の実行は禁止」
と明記する。承認を書いた便では SYNC_EXIT=0 で反映された（mail-1792339423051-ea7e2424 → LINE=YES/TOOL=YES）。
関連 [[project-cr-pc-rules-distribution]]
