---
name: feedback_fleet_pc_login_per_assigned_account
description: フリート各PCのClaude Codeは option 1(subscription)を、そのPCの担当者アカウントでログインする。既定ブラウザが個人Gmailなので必ず切替
metadata:
  node_type: memory
  type: feedback
  originSessionId: e1bd05f4-0720-4076-8b2c-05c2d2a4e216
  modified: 2026-10-09T01:58:52.070Z
---

フリートの各PCで `claude` 初回起動の `Select login method:` は必ず **1. Claude account with subscription** を選び、
**そのPCの担当者アカウント**（例: 作業用019 = nishi@orgiast.jp）でログインする。

**Why:**
- 2 の Anthropic Console account は API 従量課金になる（定額枠を使わない＝[[feedback_cost_effectiveness_first]] 違反）。
- kim@ で全PCに入れると seat を共有することになり、使用量が混ざって [[project_cost_work_loop]] / [[project_fleet_status_sheet_sync]] の
  PC別計測が成立しなくなる。

**How to apply:**
- `1` → Enter → 開いたブラウザで **担当者アカウントに切り替えてから**承認 → コードを貼る。
  そのPCの既定ブラウザは個人 Gmail であることが多く、切り替えないと個人アカウントで認証が通ってしまう
  （Drive URL の `authuser` と同じ根っこの罠 → [[feedback_drive_default_folder]]）。
- 担当アカウント（kim 回答 2026-10-08）: 作業用019・作業用004民泊用 = nishi@orgiast.jp、作業用018 = cr@orgiast.jp。台帳の担当者欄（004 は「金功勇」）より kim 回答を優先する。hostname 対応（kim スクリーンショット 2026-10-09 で確定）: 作業用019=DESKTOP-04U31RG(nishi-PC)、作業用004民泊用=DESKTOP-PPD5V8I(ラベル kimko-PC。台帳の「作業用011(=DESKTOP-PPD5V8I)」は誤り)、作業用011=hostname「作業用011」の別PC。正本は orgiast-claude-rules の fleet-pc-map.json と docs/PC名簿.md。PCの照合は CRD で接続→設定→詳細情報のデバイス名/デバイスIDが確実（host.json は管理者権限が要り読めない）。
- 「サブスクリプションがありません」で弾かれたら、そのアカウントに Claude の seat が未割当。管理コンソールで割り当てる。
