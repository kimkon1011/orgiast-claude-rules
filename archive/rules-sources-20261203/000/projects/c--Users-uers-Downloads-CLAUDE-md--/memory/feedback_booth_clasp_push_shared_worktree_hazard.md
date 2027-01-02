---
name: feedback-booth-clasp-push-shared-worktree-hazard
description: ブース制作アプリ(GAS)は clasp push -f が src/ 全体を本番へ上げるため、他セッションの未コミット変更がある作業ツリーから push してはいけない。反映は git worktree を分けて行い、本番反映だけを次回に残す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 10357af3-927a-4719-a4a3-9896c4b1e557
  modified: 2026-09-12T15:57:14.779Z
---

ブース制作アプリ (`C:\Users\uers\Downloads\ブース制作アプリ`) は GAS の container-bound script で、反映は `clasp push -f`（rootDir=src）。**push は「変更したファイルだけ」ではなく `src/` 全体を本番スクリプトへ上書きする**。

**2026-09-13 実測**: リピートタイの固定注入を実装した時点で、同じ作業ツリーに別セッションの未コミット変更が 13 ファイル（`Checklist.js` / `Code.js` / `ui/*.html` / `FeedbackRelay.js` 等）あった。この状態で push すると**他人の未完成コード（Web アプリ・コマンドキュー・トリガーに影響する層）を本番へ出してしまう**ため、push を見送り、コミットだけ残して次回へ引き継いだ。

**Why:** §「止まれ＝迂回せず透明化」に該当する。他人の作業を勝手に本番公開するのは取り返しがつかない（社員が使うアプリが壊れる）。テストが緑でも push の安全性は別問題。

**How to apply:**
- 作業ツリーが汚れている（`git status --porcelain` に自分の変更以外がある）ときに `clasp push -f` しない。綺麗になるのを待つか、**自分の変更だけを持つ git worktree を分けて**そこで push する。
- このリポジトリには **remote が無い**（`git remote -v` が空）。PR/CI フローは存在しないので、代わりに (a) `node --test test/*.test.mjs` 全緑 (b) 新規 worktree に patch を当てて commit (c) clasp push → scratch に `clasp pull` して read-back、で検証する。
- 共有ツリーでのブランチ切替は他セッションの HEAD を動かすので禁止。`git worktree add <path> -b <branch> HEAD` で分離する（`git diff -- <自分のファイル>` を patch として渡す）。
- 反映できなかった場合は Google タスクを done にせず、メモに「■ 残り: clasp push + read-back」を書いて `~/.claude/next-session.md` に検証だけの1行を残す。

関連: [[feedback-gas-clasp-unified]] [[feedback-commit-before-session-ends]] [[project_booth_construction_plan_fixed_content]] [[feedback-concurrent-sessions-share-worktree]]

**2026-09-22 追記: worktree より確実な「本番ミラー staging」方式（実測で成功）**
git worktree 方式には穴がある: (a) 未追跡の新規 src ファイル（他セッションが作って push 済み）が worktree に無く、`clasp push -f` で**本番から消える** (b) 他セッションが push 済み・未コミットの編集を HEAD の内容で**巻き戻す**。
正しい手順は「本番そのものを土台にする」:
1. scratchpad に `.clasp.json` だけコピーしたディレクトリを作り `clasp pull --project <そこの.clasp.json>`（=本番の完全コピー）
2. ローカル src と本番を**全ファイル比較**して、push で「新規追加/消滅/上書き」になるファイルを列挙する（これで巻き込みを事前に可視化できる）
3. 自分が触ったファイルだけを本番コピーへ `cp` して、そのディレクトリから `clasp push -f --project <同.clasp.json>`
4. 別ディレクトリへ `clasp pull` して staging と全ファイル diff がゼロ＋新ルールの文字列が本番に載っていることを確認
実測(2026-09-22): 現ツリーから push していたら他セッションの未 push 変更 **7 ファイル + 新規 6 ファイル**を巻き込んでいた。この方式なら本番の差分は自分の 1 ファイルだけに限定でき、汚れたツリーでも**その場で反映まで完了できる**（「次回へ持ち越し」が不要になる）。
コミットは `git commit -- <自分のファイル>` でパス指定（`git add -A` 禁止）。
