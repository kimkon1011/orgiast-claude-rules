---
name: feedback-clasp-push-from-live-overlay-when-worktree-shared
description: 共有ワークツリーに他セッションの編集中ファイルがある時は、clasp pull した live 断面に自分の変更ファイルだけ重ねて別ディレクトリから clasp push する(他人の半端な変更を本番に載せない)
metadata:
  node_type: memory
  type: feedback
  originSessionId: eb02e7a8-f269-452d-9f55-0078dc292bf8
  modified: 2026-09-25T22:29:03.308Z
---

# 他セッションが編集中のツリーから `clasp push -f` しない。live 断面 + 自分の差分だけを push する

2026-09-07 ブース制作アプリで実施。作業ツリーには別セッションが数分前に触った
Checklist 系 6 ファイルが未コミットで残っていた。プロジェクト直下で `clasp push -f` すると
それらの半端な状態がそのまま本番 GAS に乗る。

**Why:** `clasp push` は rootDir 全体を送る。共有ツリーは「自分の変更だけ」を選べない。
逆に HEAD からの clean checkout で push すると、他セッションが**すでに push 済みの未コミット変更**
(この時は Feedback.js / JobQueue.js) を本番から巻き戻す。どちらも事故。

**2026-09-26 再発**: ブース制作アプリで同じ事故をもう一度起こした。今回は `git worktree add --detach HEAD` を
使い、GAS側の変更ファイル(FeedbackRelay.js/CommandQueue.js)だけをそこへ上書きコピーしてpushした。
`git worktree add`はgit HEAD（直近コミット）からチェックアウトするだけで、**shared working directoryの
未コミット変更を一切含まない**。このとき`Checklist_submitRush`等4関数は誰かがgit未コミットのまま
本番pushしていた状態で、git HEADには存在しなかった——結果、`clasp push -f`でその4関数が本番から消えた
（数分で自己検知・復旧）。**教訓: `git worktree add`は「live断面」の代用にならない。1のとおり必ず
`clasp pull`（またはshared working directoryの`src/`を丸ごとコピー）で本物のlive断面を作ってから
自分の変更ファイルだけ重ねること。「変更する意図の2ファイルだけ上書き」では、他の84ファイルがgit HEAD由来の
古い状態のままpushされてしまう。**

**How to apply:**
1. scratchpad に `.clasp.json` だけコピーして `clasp pull` → これが「今の本番」
2. `diff -rq live/src project/src` で差分を見る。自分のファイル以外の差分 = 他セッションの編集中
3. 自分の変更ファイルだけ live/src へ `cp` し、live ディレクトリから `clasp push -f`(`.claspignore` も一緒にコピー)
4. 別ディレクトリへ再 `clasp pull` して新機能マーカーを grep(read-back verify)
5. git commit は自分のファイルだけ `git add <paths>` で。他セッションのファイルは触らない

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback-booth-drive-cmdqueue-enables-live-verify]]
