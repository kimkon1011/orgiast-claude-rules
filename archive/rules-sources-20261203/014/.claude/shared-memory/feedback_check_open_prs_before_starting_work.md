---
name: feedback_check_open_prs_before_starting_work
description: 着手前に「同じ目的の PR / 直近の main コミット」を見る。並行セッションが同じ引き継ぎから同じ実装を書いていることがある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 70f44136-8d20-4cec-bd65-48372f5c5c17
  modified: 2026-08-27T04:24:23.605Z
---

**着手前に `gh pr list --state all --limit 10` と `git log origin/main -5` を見る。** 同じ `next-session.md` を読んだ並行セッションが、同じ目的で同じ実装をしていることがある。

**Why:** 2026-08-27、GHA 長時間ジョブ短縮（estimate-amount-sync / nightly-data-sync）を Codex 2本に投げて実装させている最中に、
別セッションが **PR #75 で同じ目的の実装をマージ**した。`sync-staff-from-sheet.ts`（500件チャンク upsert + per-row フォールバック）は
**両方がほぼ同一の実装**を書いており、`import-from-customer-db.ts` も別アプローチで重複。
さらに作業中に #80 もマージされ、rebase を2回やり直した。私の branch は #75 前の main が基点だったため、
そのまま PR を出せば**相手の変更を巻き戻す差分**になっていた（`git diff --numstat origin/main HEAD` で気付いた）。

**How to apply:**
- 引き継ぎの「次の1目的」は**既に着手済みかもしれない**。まず PR 一覧と main の直近コミットで潰されていないか確認する。
- 重複していたら**相手の実装を残し、自分の重複分は破棄する**（マージ済みの方が検証も進んでいる）。
  残すのは相手が触っていない領域だけに絞る（今回は #75 が明示的に対象外とした `import-from-deal-info-sheet.ts` と、estimate のレート制御/キャッシュ層）。
- push 直前に必ず `git diff --numstat origin/main HEAD` を見て、**身に覚えのないファイルが差分に出ていないか**を確認する。
  出ていたら main が進んでいる合図で、rebase してから出す。
- 長いタスクの途中でも `git fetch` は繰り返す。main は自分の作業中に動く。


**追加(2026-08-30 再発・同じ失敗を"確認したつもり"で踏んだ)**: 引き継ぎの「マキモノの重複出品を仕組みで止める」に着手する前に
`git log --oneline -3` は打った。**しかし見たのはローカル共有ツリーの汚れたブランチ(`feat/pc-hardware-spec`)の HEAD** であって
`origin/main` ではなく、`gh pr list` も打たなかった。結果、**PR #156(+#158) で同一機能が既に main にマージ済み**なのに気付かず、
Codex へ委譲して実装・テスト・PR #159 まで作ってから `mergeable: CONFLICTING` で初めて発覚した。
→ **`git fetch` してから `git log --oneline origin/main -10` と `gh pr list --state merged --limit 10` の2本を打つ。ローカルの HEAD は main の代理にならない**
（共有ツリーは別セッションのブランチに勝手に切り替わっているので、[[feedback_concurrent_sessions_share_worktree]] と併せて必ず ref を明示する）。
先に潰しておけば、この件は**着手ゼロで終わっていた**。

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_stacked_pr_never_reaches_main]] [[feedback_split_sessions_per_task]]

## 索引の要約
- push直前に `git diff --numstat origin/main HEAD`
