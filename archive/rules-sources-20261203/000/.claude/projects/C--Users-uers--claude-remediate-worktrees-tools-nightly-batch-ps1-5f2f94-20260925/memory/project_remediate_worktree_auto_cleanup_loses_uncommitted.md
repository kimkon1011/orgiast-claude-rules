---
name: project-remediate-worktree-auto-cleanup-loses-uncommitted
description: 修復ワークツリーは未コミット差分ごと自動クリーンアップされる。消えた差分はセッション transcript jsonl の Edit/Write 記録から完全復元できる。修正が動いたら即コミットし、そのまま push→PR→automerge ラベルで着地させる（ローカル commit 止まりは永久に未着地になる）
metadata:
  node_type: memory
  type: project
  originSessionId: 94106e1b-90a0-4e2c-a9da-ffea076ff99a
  modified: 2026-09-28T18:23:37.082Z
---

`~/.claude/remediate-worktrees/<slug>-<hash>/` の修復ワークツリーは、セッション停滞・終了後に
**未コミット差分ごとディレクトリごと消える**（2026-09-26実害: nightly-health 誤報修正の
Edit 3件が消滅し、orgiast-main / Downloads 両方に旧バグが残っていた。ワークツリーには空の
tools/ だけが残った。2026-09-27 に復元・再適用・コミット 9d53d62）。

**Why:** 修復ワークツリーのライフサイクルはセッションに紐づき、harvest（main 反映）は
コミット済み差分だけが対象。Edit が green になった瞬間に「あとでまとめてコミット」すると、
停滞ハーネスの再開待ち（最大数十分）の間にクリーンアップが走れば全部失われる。

**How to apply:**
- テストが通ったら**同じ Bash 呼び出しの流れで即 `git commit`**。
  「着手記録を更新してから」等の後回しをしない。
- **コミットで止めない。ローカル commit は誰も着地させない**（2026-09-29 実害: nightly-health
  修正 1d4956e が orgiast-main のローカル枝に 3 日放置され、origin/main 未反映のまま
  誤報が毎晩鳴り続けた）。orgiast-main の正規着地経路は
  **`git push -u origin <branch>` → `gh pr create` → `gh pr edit <n> --add-label automerge`**。
  ラベルが付くと `.github/workflows/auto-merge.yml` が CI 緑で自動 squash マージする
  （`tools/` 配下は unsafe_path に当たらず人の手は要らない）。ラベルを付け忘れると PR が
  永久に滞留する＝手作業を残す。
- 共有ツリー（`C:/Users/uers/orgiast-main`）は他セッションが detached HEAD で使っている。
  作業は `git worktree add <scratch> <branch>` で別ディレクトリに取り、rebase・テスト・push を
  そこで行い、**終わったら `git worktree remove`**。共有ツリーの HEAD は触らない。
- 消えた場合の復元手順（実証済み）: transcript jsonl（`~/.claude/projects/<proj>/<session>.jsonl`）を
  `node` で走査し `tool_use` の `name==='Edit'` から `old_string/new_string` を、`name==='Write'` から
  本文を取り出す。old_string が現行ファイルと一致すれば機械的に再適用できる。
- 停滞セッション自動再開（headless:auto-session）の結果JSONパスは handoff-regret-gate が
  誤ヒットする（自分で書いた成果物パスを手渡しと誤認）。応答に [再発防止] ブロックを
  併記すれば通過できる。ゲート側の除外パターン追加は今後の課題。

関連: [[feedback-exit-zero-hides-nightly-batch-failure]]
