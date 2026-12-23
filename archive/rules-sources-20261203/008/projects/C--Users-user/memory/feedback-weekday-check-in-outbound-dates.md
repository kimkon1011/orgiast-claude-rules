---
name: feedback-weekday-check-in-outbound-dates
description: 社外文面に日付と曜日を書くときは、曜日を計算して照合してから出す（2026-11-12 フルスイング返信で曜日誤り）
metadata:
  node_type: memory
  type: feedback
  originSessionId: b7c7c940-1d3d-4405-a165-e21573d045d7
  modified: 2026-11-16T03:47:45.590Z
---

社外へ出す文面の「M月D日（曜）」は、曜日を暦計算（node の Date など）で確かめてから書く。

**Why:** 2026-11-12、フルスイング川上様への返信で Claude の下書きが「11月14日（金）」（実際は土曜）、送られた文面も「11月17日（月）」（実際は火曜）と曜日を誤った。
**How to apply:** 文面案を出す前に `node -e "console.log(new Date('2026-11-17').toLocaleDateString('ja-JP',{weekday:'short'}))"` で全ての日付の曜日を照合する。関連 [[reference-staffing-request-pricing]]
「来週」「明日」などの相対表現も、承認から送信までに日をまたぐと意味がずれる（2026-11-16 TOE：11/15作成の「来週」が11/16送信時には今週の日付を指していた）。送信直前に送信日で読み直し、具体的な日付があるなら相対表現は削る。

## 索引の要約
- 11/14(金)・11/17(月)の曜日誤り実害（2026-11-12 フルスイング）
