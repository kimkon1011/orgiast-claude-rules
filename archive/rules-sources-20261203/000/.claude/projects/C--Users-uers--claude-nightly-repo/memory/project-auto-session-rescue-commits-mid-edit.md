---
name: project-auto-session-rescue-commits-mid-edit
description: nightly-repo では auto-session-rescue が作業中の未コミット編集を rescue/ ブランチへ自動 commit・push し、作業ツリーのブランチも切り替える（2026-10-10 実測）
metadata:
  node_type: memory
  type: project
  originSessionId: eee6309f-205d-4e1a-a8d3-dfee71e61c8b
  modified: 2026-10-10T05:58:54.681Z
---

`C:\Users\uers\.claude\nightly-repo` で tools を編集している最中（2026-10-10 14:46）に、`Auto Session Rescue` が未コミットの差分を `rescue/auto-session-20261010-144603` ブランチへ自動 commit し origin へ push した。作業ツリーのブランチもその rescue ブランチへ切り替わり、以後の編集は rescue ブランチ上の未コミット差分になる。編集4か所のうち前半3か所だけが rescue コミットに入り、`git diff` には後半2か所しか出なかった。実装は `tools/rescue-policy.mjs` と `tools/dirty-worktree-guard.mjs`。

**Why:** `git diff` が自分の編集の一部しか見せないため「編集が消えた」「deepseek が本体を触った」と誤認しかけた。rescue ブランチのまま PR を作ると宛先・履歴が乱れる。

**How to apply:** nightly-repo で編集後に `git diff` が想定より小さいときは、まず `git log -3 -- <file>` と `git status -sb` で rescue コミットの有無を見る。PR を作るときは rescue ブランチの HEAD から `fix/...` を切り、残り差分を commit して `gh pr create --base main` → `tools/pr-merge.mjs`。マージ後ローカルは detached HEAD（`origin/main`）に戻す。関連: [[project-autopilot-headless-cost-enforce-blocks-verify]]
