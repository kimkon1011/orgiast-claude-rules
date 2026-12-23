---
name: project-meet-recorder-invite
description: "kim 主催の Meet に seisaku-team@ を自動招待して tl;dv 録画を確保する仕組み（2026-11-09 稼働、PR #1786）"
metadata:
  node_type: memory
  type: project
  originSessionId: 075e2654-4b50-477e-9dd5-fdd0a98c38e3
  modified: 2026-11-09T07:29:36.462Z
---

tl;dv の録画ボットは seisaku-team@orgiast.jp のカレンダーにある Meet にしか入らない。2026-11-06「M：エイト」は kim 主催・招待者なしで録画ゼロだった（tl;dv 両キー・Tactiq・Plaud・Drive の Meet 録画/Gemini メモ、すべて該当なし）。

対策として `tools/meet-recorder-invite.mjs` を作った（PR #1786、2026-11-09 マージ）。DWD で kim@ を代行し、14日先まで、kim 主催の Meet に seisaku-team を `sendUpdates=none` で追加する。対象は「社外の参加者が1人以上」または「招待者なしで題名が M：/M: で始まる」予定。題名に「録画不要」と入れた予定は除外。Windows タスク `OrgiastMeetRecorderInvite`（30分ごと、kim-PC だけ）。

**Why:** kim は社外打合せを自分のカレンダーだけに入れることが多く、そのままだと録画が漏れる。
**How to apply:** 「tl;dv に録画が無い」と言われたら、まずこのタスクのログ `~/.claude/logs/meet-recorder-invite.jsonl` と、その予定の題名が条件に合っていたかを確認する。招待者なしの個人予定（例：マハタパスサダナ）を拾わないため、題名が M: で始まる予定だけを対象にしている。

関連の罠: nightly-repo に別セッションの未コミット変更があると、退避の git が他タスクと競合してタイムアウトする。それでも試行済みとして6時間の再試行待ちになり、同期が半日止まる（2026-11-09 実測）。新しいタスクの登録（`Resolve-RegisterRepoRoot`）は、同期が戻るまで止まったまま（fail closed）になる。
