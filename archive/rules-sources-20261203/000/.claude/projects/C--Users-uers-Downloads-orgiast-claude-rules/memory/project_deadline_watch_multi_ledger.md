---
name: project-deadline-watch-multi-ledger
description: deadline-watch は台帳が複数(1iR9/1xOB/1obs)あり席ごとに config が違う。primary 混入は他台帳・既定値が原因（2026-11-26）
metadata:
  node_type: memory
  type: project
  originSessionId: 0211f8bf-228a-4be9-a8c5-4c97d29df3fc
  modified: 2026-11-26T03:02:45.616Z
---

期限台帳は少なくとも3つ（kim-PC config の 1iR9…, 他席の 1xOB…, 1obs…）。予定IDは sha256(sheetId:rowId) で、どの台帳由来か逆算できる。kim-PC の config だけ変えても他台帳の生成器には効かない。2026-11-26 に PR #2791/#2794 で「金さん本人作業→primary、AI/他社員→タスク(orgiast.jp_qqukp0gg2l94o501uhugn0i63s@group.calendar.google.com)、時間付き重複→タスク、件名【顧客名様】内容（コード）」に変更。

**Why:** config 変更後も primary に【期限】が出続けた原因の特定に時間がかかった。
**How to apply:** 【期限】予定の置き場所の不具合は、まず予定IDのハッシュでどの台帳・どの席の生成か照合する。Bash は lane-guard で止まりやすいので、カレンダー操作は Codex 委譲＋MCP で読み戻し検証。報告: C:\Users\uers\gb-reports\kigen-cal-fix-1126\REPORT.md
