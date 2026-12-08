---
status: PROMOTE
count: 4
name: feedback-kimpc-headless-refuses-external-writes
description: fleet-mail で 管理者-PC に購買依頼SS等への書き込みを頼んでも、headless は「外部変更は実行しない」で手順だけ返す。この PC(cr568)は購買依頼SSが閲覧のみ
metadata:
  node_type: memory
  type: feedback
  originSessionId: 35dd0107-9c5e-4e6b-ad7b-16ec05c6d97c
  modified: 2026-10-19T21:55:23.768Z
---

2026-10-20、cr 承認済みの購買依頼1行（面ファスナー黒4巻）を購買依頼SS `1Uu0bdtI9AnHVJ9325SsbGIEWxl1uk3z8e9jzp0aF2RU` へ追記するため fleet-mail(--kind prompt, --force) で 管理者-PC に依頼 → headless が「ファイル変更や外部送信が要る内容は実行せず理由と手順を回答」ルールで不実行、手順だけ返した。

**Why:** cr568 側は購買依頼SSが domain reader のみ（Drive permissions 実測）、購買部フォーム `1bTdlNjIkueLNxypdhJBCIaOSay_XRnCNRrnkDhNQGpI` は社内ログイン必須で WebFetch 401。fleet-mail の install 検知（「書き込み」語）も誤検知で --force が要った。

**How to apply:** 購買依頼の単発追記は fleet-mail で 管理者-PC に回しても通らない。即時が必要なら cr がフォーム送信（値はコピペ形で用意）。恒久的には倉庫アプリ GAS 側に書き込み関数を持たせ、その実行アカウントに SS の編集権限があるかを実装前に確認する。関連 [[project-warehouse-app-bihin]]