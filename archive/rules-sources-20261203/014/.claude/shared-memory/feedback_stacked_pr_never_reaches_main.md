---
name: feedback_stacked_pr_never_reaches_main
description: base を機能ブランチにした積み上げPRは、マージしても main に届かない。古いブランチから main へPRを出すと他セッションの作業を消す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4d2912b2-19de-4dfd-98ae-d903cebf1f3c
  modified: 2026-08-21T07:45:51.495Z
---

**PR の base を機能ブランチにして積み上げると、マージしても内容が `main` に入らない。** GitHub は base ブランチがマージされると子PRを `main` へ自動リターゲットするが、**先にマージされてしまうと機能ブランチに入ったまま**になる。`Merged` 表示になるので気づきにくい。

**How to apply:**
- **PR の base は原則 `main` にする**。積み上げが必要でも、先行PRのマージを待って main から切り直す方が安全。
- マージ後は必ず **`main` に実物が入ったかを確認**する: `git cat-file -e origin/main:path/to/file` や `git show origin/main:FILE | grep <マーカー>`。「PR が Merged」を完了判定にしない（[[feedback_execute_verify_before_done]]）。
- 出し直すときは **古いブランチから `main` へ PR を出してはいけない**。作業ツリーが共有され並行セッションが `main` を進めているため、古い基点からのPRは**他セッションの成果を削除する差分になる**。実際に feedback-widget / session-triage / redact-secrets / session-auto-close を消す差分になっていた。
- 正しい直し方: `git worktree add -b <新ブランチ> <dir> origin/main` してから **自分のコミットだけ cherry-pick** する。出した後 `git diff --numstat origin/main HEAD` で**削除行が自分の変更分だけ**かを必ず確認する。
- 並行セッションが同じ作業ツリーで別ブランチにコミットしている場合があるので、コミット前に `git log --oneline -3` で**自分の想定と HEAD が一致しているか**を見る（他セッションのコミットが自分のブランチに乗っていた実例あり）。

**Why:** 2026-08-19、PR #11 を base=機能ブランチで作り、user がマージしたが `main` に届かず配布されなかった。`main` から切り直して PR #15 として出し直して解決。関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_self_merge_own_prs]]

## 索引の要約
- baseは常にmain。出し直しはmainからcherry-pick
