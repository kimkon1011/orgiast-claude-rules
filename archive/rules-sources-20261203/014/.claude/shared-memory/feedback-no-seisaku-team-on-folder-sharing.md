---
count: 2
name: feedback-no-seisaku-team-on-folder-sharing
description: seisaku-team@orgiast.jp を Drive フォルダの共有に付けない（誰が編集したか分からなくなるため。管理者 2026-11-11）
metadata:
  node_type: memory
  type: feedback
  originSessionId: c022e6a7-18fd-4dac-a461-b3e00c62ebc9
  modified: 2026-11-11T06:47:19.037Z
---

seisaku-team@orgiast.jp（共有アカウント）を案件フォルダ・アーカイブ（03client2）などフォルダの共有に付けない。個人アカウント（syain@ グループ経由など）で権限を持たせる。

**Why:** 管理者「seisaku-team@ の権限をフォルダ全体にすると中身の編集を誰がしたかわからなくなるので、さけています」（2026-11-11、佐藤さんの 03client2 権限依頼への返信）。進行中ルート 1project には seisaku-team@ が付いているが、それを写す処理では除外する。
**How to apply:** 共有を「親と同じに揃える」系の処理・スクリプトでは seisaku-team@ を除外リストに入れる。移動・整理の作業はアプリ（管理者 権限のキュー実行）か cr@ で行い、seisaku-team@ への権限付与で解決しない。関連 [[project-archive-folder-03client2-automation]] [[feedback-share-staff-via-syain-group]]

## 索引の要約
- 編集者が追えなくなる（管理者 11/11）
