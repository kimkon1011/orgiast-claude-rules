---
status: PROMOTE
count: 3
name: feedback-google-workspace-not-office-files
description: 業務の表・文書・スライドは Google スプレッドシート／ドキュメント／スライドで作る。xlsx/docx/pptx を作って渡さない（管理者 2026-11-05・全PC全アカウント）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-05T08:15:41.388Z
---

リスト・台帳・明細・議事録・企画書などは最初から Google Workspace 形式で案件 Drive に作る。.xlsx 等をローカルで作って Drive にそのまま上げない。

**Why:** 2026-11-05 260430EIG で打診先145社・候補15社・学生43団体のリストを openpyxl の xlsx で作り drive-upload でそのまま上げた。管理者 から「なんでエクセルで作るの？他の Claude Code でもそんな展開になったことない。全部 Google Workspace で」と指摘。

**How to apply:** Codex 等への指示書にも「出力は Google スプレッドシート（Drive フォルダ ID）」と書く。スクリプトで作った xlsx は、drive-auth の getDriveToken で multipart metadata に mimeType=application/vnd.google-apps.spreadsheet を入れて変換アップロードする（2026-11-05 実測で成功）。旧 xlsx の名前に【旧・スプレッドシート版へ移行済み】を付ける。全社ルール化と drive-upload の既定変換は PR（rule/google-workspace-first）で配布。関連: [[feedback-case-materials-to-seisaku-folder]]
