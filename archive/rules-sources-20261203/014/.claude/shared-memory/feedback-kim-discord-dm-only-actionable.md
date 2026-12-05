---
status: PROMOTE
count: 8
name: feedback-管理者-discord-dm-only-actionable
description: 管理者 への Discord DM は全面停止（例外なし・完了/進捗/警告も含む）。報告は 管理者-inbox に積みセッションで伝える。DM への 管理者 の返信は誰も読まない
metadata:
  node_type: memory
  type: feedback
  modified: 2026-11-10T00:37:23.564Z
  originSessionId: 8c737e6b-61d0-4ebf-96cb-4081c6b2c350
---

2026-11-10 管理者 指示（全アカウント全PC全 Claude Code へ汎用ルール化も依頼）:「Discord での報告は全て止めて、セッションで行うようにして」。
旧ルール（10/25: 要対応・警告・定期レポートの3種だけ DM 可）は廃止。10/27 に全廃（PR #1630）したが、11/08 の PR #1688（rescue ブランチ cherry-pick）が許可リストを復活させ、ClaudeInboxBridge Bot から「自動進行が完了しました」DM が再び届いていた。

**Why:** 管理者 は Discord DM に返信しても、それを読む仕組みが無い（discord-autoreply はサーバー内メンションだけ読む）。返事はセッションでしか回収できないため、DM は 管理者 に無駄な往復を生む。
**How to apply:** 管理者 宛の報告・質問は `node tools/管理者-inbox.mjs --add` か notify-管理者（管理者 宛は inbox のみ）で積み、セッションの最終メッセージで伝える。管理者 宛の Discord DM 経路・許可リストを復活させない。rescue/cherry-pick で全廃済み経路が戻る型は静的テスト 管理者-discord-dm-ban で止める（2026-11-10 委譲の PR）。
関連 [[feedback-fork-pr-cannot-automerge]]
