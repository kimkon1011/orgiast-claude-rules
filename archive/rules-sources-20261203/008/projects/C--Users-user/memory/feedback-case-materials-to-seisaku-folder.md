---
name: feedback-case-materials-to-seisaku-folder
description: 案件で作った制作物（チラシ・画像・リスト・Doc・Excel）は必ず Drive の案件フォルダ内「制作」配下のサブフォルダに保存する（kim 2026-11-04）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-04T12:50:44.830Z
---

案件で作成した資料は、ローカル（デスクトップ等）や個人の「作業ファイル」フォルダではなく、Drive の案件フォルダ内「制作」フォルダの該当サブフォルダ（00預かり素材／01企画・提案／02手配／03ネガチェック・打合せ資料／04制作／05本番使用最終版／06アフターフォロー）に保存する。

**Why:** 2026-11-04 260430EIG で、学生団体リストの Excel をデスクトップにだけ保存し、告知画像やプレス情報 Doc が案件フォルダ直下・kim@ の作業ファイル・cr@ の申請書類に散らばっていた。kim から「制作で作成した資料はすべてドライブの案件制作フォルダに保存して」と指示された。

**How to apply:** 作成した時点で、案件の「制作」配下に直接保存する（Drive MCP の create_file で parentId を指定）。他の PC に制作を頼むときも、保存先に「制作」配下のフォルダ ID を書く。seisaku-team@ が所有していないファイルは移動できない（"The caller does not have permission"）。その場合はコピーせず、所有者の PC（kim-PC の DWD）に移動を頼む。260430EIG の「制作」= 1j_tcBhVMon7Q5rfKWtj8vbXc-m5hqHQb。
[REDACTED]

user-PC の中継経路（drive-upload・drive-read）は約2.5MBを超えるファイルで HTTP 413 になる（2026-11-05 実測: 2.3MB 可、6.5MB・8MB・9.6MB 不可）。大きい PDF は確認用 PNG から軽い閲覧用 PDF を作って上げ、印刷用はローカルに残して報告する。

## 索引の要約
- ローカル・作業ファイルに置かない。他人所有は所有者PCに移動依頼（2026-11-04 kim）
