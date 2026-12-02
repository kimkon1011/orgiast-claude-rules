---
name: feedback-check-upstream-before-implementing
description: 共通ツールを直す前に正本 main とマージ済み PR を必ず確認する。古いローカルコピーを見て「壊れている」と判断しない
metadata:
  type: feedback
  count: 4
  status: PROMOTE
  promoted_to: tools/exec-tree-edit-guard.mjs（実行ツリー直接編集を PreToolUse で deny・PR #1153）
  promoted_at: 2026-10-26
---

`~/orgiast-claude-rules` は **git 管理外のただのコピー**で、平気で数日〜数週間古くなる。**手元のコードだけを読んで「実装が無い／壊れている」と判断してはいけない。**

**How to apply**: 共通ツール（`tools/*.mjs`・`skills/`・`docs/`）を直す前に、必ずこの順で確認する。

1. `gh pr list --repo kimkon1011/orgiast-claude-rules --state all --limit 60 --json number,title,state,headRefName --jq '.[] | select(.title|test("<キーワード>";"i")) | "\(.number)\t\(.state)\t\(.headRefName)\t\(.title)"'`
2. `gh api "repos/kimkon1011/orgiast-claude-rules/contents/<path>?ref=main" --jq .content | base64 -d` で **main の実物**と手元を突き合わせる
3. 正本が既に直っているなら**自作せず** `node ~/orgiast-claude-rules/tools/onboarding-sync.mjs --force` → `node tools/register-hooks.mjs --hooks-only`

**Why / 実害 (2026-08-31)**: 「`/session-start` の自動起動を VSCode だけにして」と言われ、手元の `next-session-launch.mjs` が既定 terminal だったので**ゼロから実装し直した**（pickRoute 改修・テスト追加・docs 更新で数十分）。だが正本には既に **#162（既定を VSCode に）/ #169（code.cmd 無しでもターミナルへ落とさない）/ #152（フォルダ信頼の事前登録で確認ダイアログを消す `applyTrust`）** がマージ済みで、**手元が #144 の時点で止まっていただけ**だった。自作版には #152 の信頼事前登録が無く、正本より劣っていた。user の「もともと似たようなものがないか調べて。他のパソコンでも実行したから」で発覚。**他PCが同じルールリポで先に直している前提で動く。**

**症状の見分け方**: 「設定ファイルに書いたのに効かない」「ドキュメントにあるフラグが実装に無い」は、**バグではなくローカルが古い**サインのことが多い。まず sync。

関連: [[project-session-auto-relaunch]]、[[feedback-fork-pr-no-push-access]]（正本への経路）、[[feedback-repo-search-before-declaring-absent]]（不在と断定する前に探す）

## 索引の要約
- ローカルコピーは古い。自作より onboarding-sync。#152/#162/#169 を作り直した実害
