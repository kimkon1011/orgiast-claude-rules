---
name: project-plaud-readable-from-all-pcs-via-tldv-drive
description: Plaud録音は鍵の無いPCでもDriveのtl;dv会議記録フォルダ(1-X9Q3...、orgiast.jpドメイン閲覧可)からfullText検索で読める。新規の書き出し実装は不要
metadata:
  node_type: memory
  type: project
  originSessionId: c60b9ec1-bff1-4f79-a429-9914eb00ab41
  modified: 2026-11-18T06:53:21.077Z
---

Plaud の録音は kim-PC が毎時 Plaud → tl;dv（OrgiastPlaudToTldv）→ Drive（tldv-drive-backfill.mjs、PR #1798）へ書き出している。置き場は Drive フォルダ `1-X9Q3tD2BaGONEbYDn6LShgLpeO2rMJX`（owner=seisaku-team@、domain orgiast.jp reader）。他PCは Plaud の鍵が無くても Drive コネクタの `search_files` で読める。

**Why:** 2026-11-17、別アカウントPCの Claude が「Plaud の鍵が無い」として長岡さんMTG（八州電工、Doc `1ILOgWBvF7nWWoroRi_yQJQnIWLFS60drSEdRxSGHZU8`、題名は「Plaud録音 2026-10-30 19:57」、本文では「八島電工」と誤認識）を取れず kim に手作業を頼んだ。前セッションは Plaud→Drive 直接書き出しの新規実装まで設計したが、既存経路で足りていた。

**How to apply:**
- 「Plaud が取れない」相談は、まず上記フォルダを `fullText contains` で複数語検索（題名が日時だけのことがある・固有名詞は誤認識あり）。新規実装を設計する前に既存の同期経路（tldv-drive-backfill）を確認する。
- 3時間超・5分未満は tl;dv が受け付けないので Drive に無い（3時間超は約2割）。その分だけが本当のギャップ。
- genbateam.toho@gmail.com など orgiast.jp 外のアカウントは読めない。共有追加は権限変更なので kim 承認（kim-inbox key=plaud-drive-genbateam-access）。
- スキル `case-consult-sources` §5 に同内容を追記（PR #2322）。

関連: [[project_plaud_to_tldv]]
