---
name: feedback_git_bash_date_not_jst
description: "kim-PC の Git Bash の `date` は JST ではない。昼夜判定・期限計算は node の toLocaleString(timeZone:'Asia/Tokyo') で取る"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 53f9ad29-1c5f-4ab5-9c57-960cfd1f5be7
  modified: 2026-11-22T01:36:39.222Z
---

kim-PC の Git Bash で `date` を叩くと JST ではない時刻が出る（2026-11-22 実測: 実際は JST 09:43 頃なのに `4:43 AM`）。これを読んで「深夜なので夜間作業も対象」と kim に誤って伝えた。

**Why:** /session-start の日中/夜間の切り分け（【夜間】の除外）や期限計算が、5時間ずれた時刻で判断されてしまう。

**How to apply:** 現在時刻は `node -e "console.log(new Date().toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}))"` で取る。`date` は使わない（使うなら `TZ=Asia/Tokyo date`）。関連: [[feedback_split_sessions_per_task]]
