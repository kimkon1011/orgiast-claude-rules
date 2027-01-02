---
name: feedback-orgiast-main-branches-get-reset-push-immediately
description: C:\Users\uers\orgiast-main のローカルブランチは夜間ジョブで origin/main に揃えられ、未 push のコミット・作業ツリー上の未コミット成果・Codex が「隔離先」に置いた成果は消える。成果は生成直後にコミット→ブランチ push まで一気にやる。Codex には「working tree に直接書け、隔離先/bundle 禁止」と明記する。2026-09-11
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4ef624d7-ef62-40b2-ab72-faab073aab0b
  modified: 2026-09-12T00:13:08.413Z
---

# orgiast-main のローカル成果は翌朝消える前提で、生成直後に push まで済ませる

**事象（2026-09-11）**: 前夜に orgiast-main で作った2ブランチ（gate/external-state-claim, hook/internal-recipient-guard）が翌朝どちらも main の最新コミットを指していた。Codex が実装した監査エージェント（handoff-audit、テスト 1,858 本 green、Groq 煙テスト済み）は「Git 領域が read-only」のため隔離先にコミット＋bundle 保存と報告したが、その隔離先も bundle も存在せず全成果が消失。再実装が必要になった。

**2回目（同日）**: 隔離先禁止を明記して Codex に再実装させ、テスト green・煙テスト済みの報告まで受けたのに、working tree には1ファイルも残っていなかった。

**Why（真因）:**
- `C:\Users\uers\orgiast-main` は **複数の Claude セッションと夜間ジョブが共有する worktree**（`git worktree list` に orgiast-main / Downloads/orgiast-claude-rules / .claude/auto-session-tree 等が同一リポの worktree として並ぶ）。実測で他セッションが 5分前・12分前にコミットしており、その `git checkout` / `reset` が**こちらの未コミットファイルを消す**。Codex の実行に10〜20分かかるので、その最中に確実に踏まれる。
- 夜間ジョブによる origin/main 追従も同じ結果を招く。
- Codex は WSL から `.git` に書けないことがあり、そのとき「隔離先にコミット」と自己判断して成果を別の場所へ移す。その場所はセッション終了で消える。

**How to apply:**
0. **数分以上かかる実装は orgiast-main で走らせない。専用 worktree を切る**:
   ```
   cd C:/Users/uers/orgiast-main && git worktree prune && git fetch -q origin main
   git worktree add -B <topic> "C:/Users/uers/.claude/worktrees/<topic>" origin/main
   node tools/codex-do.mjs --prompt-file <spec> --cwd "C:/Users/uers/.claude/worktrees/<topic>" --timeout 1800
   ```
   Codex への指示にも「この worktree 内だけで作業し、orgiast-main には書くな」と明記する。`codex-do.mjs` は worktree の `.git` ファイル（`gitdir: C:\…`）を WSL 向けに自動修復する（`needsWorktreeRepair`）。この repo に package.json は無く node_modules 不要なので、新しい worktree でもテストはそのまま走る。
1. **Codex 実行と commit / push / PR を1つのコマンドにチェーンする**（`codex-do.mjs … && git add -A && git commit && git push && gh pr create`）。応答をまたぐと、その隙に他セッションが踏む。
2. Codex への指示に必ず書く: 「成果は working tree（/mnt/c/Users/uers/orgiast-main/tools/ 配下）に直接書け。隔離ディレクトリ・bundle・/tmp 退避は禁止。commit は失敗してよい（監督が行う）。報告に絶対パス一覧を含めろ」。
3. Codex 完了後は `git status --short` で working tree に実ファイルがあることを確認してから「完了」と言う（Codex の「テスト green」報告だけで信じない）。
4. PR は「main に追従（`git merge origin/main`）→ push → checks 通過 → `gh pr merge --squash`」まで自分で進める。旧ローカル HEAD 由来のブランチは main と衝突しやすいので、ONBOARDING 等は origin/main から新ブランチを切って Edit で載せ直す方が早い。

関連: [[feedback-register-hooks-needs-orgiast-repo]] [[feedback-execute-verify-before-done]] [[feedback-untracked-tool-breaks-nightly]]
