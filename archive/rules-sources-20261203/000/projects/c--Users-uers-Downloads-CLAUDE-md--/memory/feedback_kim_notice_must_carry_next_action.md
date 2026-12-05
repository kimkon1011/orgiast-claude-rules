---
name: feedback_kim_notice_must_carry_next_action
description: kim 宛の自動通知は「何が起きた／次に自動でやること／kim がすること」の3点必須。全件羅列・内部IDだけの通知と、平易化で語を削除するフォールバックは禁止（2026-10-20 kim 指摘）
metadata:
  node_type: memory
  type: feedback
  originSessionId: dde54fd7-3eb6-4e40-b635-618869fc0092
  modified: 2026-10-20T11:33:27.986Z
---

kim 宛 Discord DM（ClaudeInboxBridge 経由の全自動通知）は、1件ごとに **何が起きたか／次に Claude が自動でやること／kim がすること** を必ず含める。共通ヘルパーは `tools/lib/kim-notice.mjs`（formatKimNotice）。

**Why:** 2026-10-20 kim「報告だけされてもよくわからない報告しておわりになってない？」。実測した原因は3つ。
1. auto-progress-digest が台帳の open 行 164 件を毎回全部送っていた（13通×1日5回）。うち 96 件は夜間バッチ（`~/.claude/nightly-repo`）の定型宣言で、誰も追わず「証拠なし=stalled」が溜まり続けた。
2. plain-ja（平易化層）の除去フォールバックが、LLM 失敗時に PC 名・ID・日時を空白に置換し「・／約束: の受信タスクが返信を拾う」のように主語の無い文にしていた。読めない文より主語の無い文のほうが有害。
3. 台帳に `nextKim`（kim がすること）があるのに本文に出していなかった。判定 LLM 全滅時は決定論判定で 154 件が一斉 stalled になり自動再開まで走った。

**How to apply:**
- 通知文を新設・変更するときは formatKimNotice を通す。送るのは「変化があったもの」「判断が要るもの」だけ。無人セッション（nightly-repo / auto-session / scratch 配下）の約束は DM に出さず件数だけ。
- 平易化は LLM が失敗したら原文を残す。語を削って意味を壊さない。
- 「分かりにくい」と言われたら、その1通の翻訳で終えず送信元の設計（何を・いつ・何件送るか）まで直す。関連 [[feedback_discord_plain_japanese]] [[feedback_autopilot_done_needs_real_outcome]]
