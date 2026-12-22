---
name: feedback-failure-notice-must-carry-fix
description: kim 宛の自動通知を「failed/停止しました」だけで終わらせない。原因の実証＋自動修復または修復起票まで済ませてから送る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5b93faa0-b8b5-44b5-bba7-84ce41081717
  modified: 2026-10-23T04:51:03.457Z
---

kim 宛の自動通知（quota-sweep・auto-session・lane-doctor・夜間復旧など）を「失敗しました」「停止しています」だけで送らない。送る前に原因をログで実証し、自動修復するか修復タスクを起票して、その結果を本文に書く。Claude 側でできる確認（接続して確認・対応を選ぶ など）を kim に頼まない。

**Why:** 2026-10-23 に kim から「失敗したという報告だけで終わってないかな」「失敗で終わらず原因を調べて解決して。今後長期的に起こらないように」と指摘された。実測では48時間で Bot から kim への DM が399件あり、そのうち約140件が原因も対処もない失敗・停止の報告だった。quota-sweep は直近6回が全部 failed で、PR #1014 は CI 成功なのに failed と表示されていた。

**How to apply:** 失敗を通知する仕組みを作る・直すときは、通知本文に「原因:」と「対処:」を必須にする（tools/notify-kim.mjs のゲートで機械的に担保する。2026-10-23 に Codex へ依頼済み）。同じ原因の通知は24時間に1回へまとめる。通知系を直したら、完了報告の前に本物の Discord へ送って読み戻すところまで確認する（同日、偽の送信関数での確認だけで完了報告し、kim に「テストはされてたかな」と指摘された）。関連: [[feedback_never_handoff_doable_work]] [[feedback_minimize_user_work_absolute]]
