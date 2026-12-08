---
name: feedback_chase_unanswered_in_session
description: kim の返事が無い件（判断依頼・自動進行の判断待ち）は DM 1回で終わらせず、SessionStart と各セッションの応答冒頭に「📌 kim の返事待ち」として出し、返事が来るまで追う。注入文に「kim に見せろ」が無いと監督は読み流す（2026-10-23 kim 指示）
metadata:
  node_type: memory
  type: feedback
  originSessionId: dde54fd7-3eb6-4e40-b635-618869fc0092
  modified: 2026-10-26T23:50:17.883Z
---

kim の返事待ちは、セッション開始時と各セッションの応答冒頭に必ず見せて追いかける。答えはそのセッションで受け取り、元の作業へ届ける。
**2026-10-27 更新:** 実装は `tools/kim-inbox.mjs`（台帳 `~/.claude/kim-inbox/`、`--answer <id> --body-file <f>`）に統一。旧 `feat/kim-awaiting` ブランチは未マージのまま放置されていたので使わない。Discord 報告は全面停止 → [[feedback_kim_reports_in_session_not_discord]]

**Why:** kim 2026-10-23「セッションでも、セッションスタートでも取り上げておいかけるようにして。返答が無いものは。」実測では、他PCからの判断依頼は hook の注入文に毎ターン並んでいたのに、文言が「判断依頼は kim に確認して回答する」だけで「kim に見せろ」と指示していなかった。監督は丸1日一度も kim に見せなかった。自動進行の判断待ちは DM 1回きりで、セッションには出ていなかった。
一方「【必須】応答の冒頭で user に見える形で『…』と報告せよ」と書いた auto-progress-inbox-hook には監督が確実に従った。

**How to apply:**
- 監督として: 注入文に kim 宛の判断依頼・作業依頼があれば、今回の依頼と無関係でも応答冒頭で平易に1行ずつ見せる。読み流さない。
- 仕組みとして: kim に見せたい情報を hook で注入するときは「【必須】応答の冒頭で user に見える形で…表示せよ」と書く。単なる参考情報の書き方にしない。毎ターンは出さず、初回・3時間ごと・内容変化時に絞る（キャッシュ保護）。
関連 [[feedback_kim_notice_must_carry_next_action]]
