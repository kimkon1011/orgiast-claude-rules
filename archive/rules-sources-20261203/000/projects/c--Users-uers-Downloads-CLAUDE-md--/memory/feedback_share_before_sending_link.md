---
name: feedback_share_before_sending_link
description: 人に渡すファイルのリンクは、渡す前に相手へ共有設定を済ませる（作成時 --share / drive-share.mjs）。アクセス権リクエストを相手に踏ませたら事故
metadata:
  node_type: memory
  type: feedback
  originSessionId: 28a65bd9-0d09-4605-84f7-98315b4e3206
  modified: 2026-10-17T07:10:09.915Z
---

誰かに見せる前提のファイル（Google Docs/Sheets/Drive、GitHub 等）は、リンクを渡す前に Claude がその相手へ共有する。社内=編集者、社外=コメント可が既定。リンクには「<相手> に共有済み（<権限>）」を併記する。

**Why:** 2026-10-17、AI が作った Doc を kim が澤山さんへ送ったが未共有で、出先の相手が承認リクエスト→kim が手で共有。kim「物凄い手間でコスト。全PC全アカウントの汎用ルールに」。

**How to apply:** 作成時は gdoc-create / gdoc-publish / drive-upload に `--share <メール>`、既存は `node tools/drive-share.mjs --id <URL> --to <メール>`。宛先メールは discord-member-directory 等で引く。正本は ONBOARDING §1.5.0.1、機械化は PreToolUse share-before-send-gate。関連: [[feedback_minimize_user_work_absolute]]
