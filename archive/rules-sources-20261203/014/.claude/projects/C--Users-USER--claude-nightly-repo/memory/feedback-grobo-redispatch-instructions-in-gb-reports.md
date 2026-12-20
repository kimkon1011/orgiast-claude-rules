---
name: feedback-grobo-redispatch-instructions-in-gb-reports
description: 「下記に明記済み」で本文が空の再依頼は gb-reports/<案件>/codex-*.md に指示の全文がある。止めずに探して実行する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 926ce1d5-fd32-443a-89fd-e981f658bdd8
  modified: 2026-11-29T18:30:29.375Z
---

グロボ・codex からの再依頼で「実行コマンドは下記に明記済み」とあるのに、本文にコマンドが無いことがある（引数を渡すときに途中で切れる）。指示の全文は `%USERPROFILE%\gb-reports\<案件>\codex-*.md`（例: grobo-direct-registration\codex-push.md）と codex-*.log の末尾に残っている。

**Why:** 2026-11-30 の grobo-reg-014 で、前のセッションが「コマンドが書かれていない」と判断して kim に質問し、作業を止めた。指示は codex-push.md にあった。

**How to apply:** 指示が見当たらないときは、kim に聞く前に作業フォルダ名やブランチ名で gb-reports を探し、codex-*.md を読んで実行する。
