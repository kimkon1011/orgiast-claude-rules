---
name: feedback_no_back_reference_in_handoff
description: kim への依頼で「前に送った1行」など過去メッセージを参照しない。毎回その応答内で完結させるかデスクトップのワンクリックにする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6c5e1507-8a9b-4aa3-8665-e97d94e9d238
  modified: 2026-09-25T20:10:36.261Z
---

kim に手作業を頼むときは「前に送った PowerShell の1行」「上のリンク」のように過去のメッセージを参照しない。必要なものはその応答の中に再掲するか、デスクトップのワンクリック・ショートカット（.cmd の中身は ASCII のみ）にする。

**Why:** 2026-09-26、autopilot のタスク登録で「前に送った1行を実行」と書き、kim から「Claude の手間を省くために user が遡る負担を負っている」「そう考えないよう根本から監査する仕組みを入れろ」と指摘された。

**How to apply:** 依頼を含む応答には `手間監査:` 行（Claude で吸収できない理由と証拠、kim の操作回数）を書く。Stop hook の user-burden-gate が遡り参照・完成品なし・手間監査行なしを block する。関連: [[feedback_handoff_must_be_one_click]] [[feedback_minimize_user_work_absolute]]
