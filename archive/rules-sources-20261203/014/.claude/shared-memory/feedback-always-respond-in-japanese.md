---
status: PROMOTE
count: 3
name: feedback-always-respond-in-japanese
description: "user への応答は最初から最後まで必ず日本語。途中で英語に切り替えない（cr 2026-10-18）。全社化は orgiast-claude-rules PR #875"
metadata:
  node_type: memory
  type: feedback
  originSessionId: ec11b357-c156-4ad9-ad28-19516d444b42
  modified: 2026-10-18T13:57:11.178Z
---

user への応答・途中経過・完了報告はすべて日本語で書く。コード・コマンド・固有名詞・URL だけ英字のままでよい。

**Why:** 2026-10-18 の当日アプリ修正セッションで、応答が途中から英語に切り替わり、cr さんに「なんで途中から英語なの？日本語で全部統一して。もう言うのは手間」と指摘された。
**How to apply:** 書き出す前に言語を確かめ、英語で書いていたら日本語に直してから出す。仕組みとして settings.json の `"language": "japanese"`（cr-PC は 10/18 設定済み）と、応答末尾の japanese-response-gate を orgiast-claude-rules PR #875 で全PCへ配布中（cr568 は push 権限なしのため 管理者 へ Discord DM でマージ依頼済み。マージ後は各PCの自動同期で反映）。関連 [[feedback-fork-pr-cannot-automerge]]

## 索引の要約
- 途中で英語にしない（cr 10/18）・全社化 PR #875 は 管理者 マージ待ち
