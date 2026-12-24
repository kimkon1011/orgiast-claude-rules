---
name: project-worktree-inventory-pr2549
description: "worktree-inventory 相対 gitdir 保護 PR#2549 は 11/22 09:02 JST マージ済み。pr-merge は detached HEAD の nightly-repo から呼ぶと --delete-branch で exit 1 だが、マージ自体は成功する"
metadata:
  node_type: memory
  type: project
  originSessionId: ef3fd54b-4fa1-4181-85b3-0d7b37c2fe84
  modified: 2026-11-25T07:28:30.736Z
---

2026-11-22 無人セッションで PR#2549（fix/worktree-inventory-relative-gitdir、head 70040fcf）を着地。CI 4件合格、Windows 実リポ（C:/Users/uers/Downloads/wt-inventory-relgitdir）で `node --test tools/worktree-inventory.test.mjs tests/worktree-inventory.test.mjs` 42 pass。mergedAt 2026-11-22T00:02:51Z、merge commit dd9f9de4。対応不要。

**Why:** pr-merge.mjs は `gh pr merge --delete-branch` を使うため、detached HEAD の nightly-repo から呼ぶと「could not determine current branch」で exit 1 になる。それでもマージは完了しており、終了コードだけ見ると失敗と誤認する。

**How to apply:** pr-merge が exit 1 でも、`gh pr view <番号> -R kimkon1011/orgiast-claude-rules --json state,mergedAt` で読み戻してから判断する。worktree-ish な場所から呼ぶと STALE-WORKTREE hook が止めるので、nightly-repo で実行する。作業ツリー C:/Users/uers/Downloads/wt-inventory-relgitdir は片付け候補（削除は kim 許可後）。同じ目的で並行着手した重複ツリー C:/Users/uers/Downloads/wt-inv-junction（ブランチ fix/worktree-inventory-junction-gitdir、未コミット差分なし・PRなし）も片付け候補。11/25 の本番実行で keep-repair 71・prune 4・keep-error 0 を確認（効果確認済み）。
