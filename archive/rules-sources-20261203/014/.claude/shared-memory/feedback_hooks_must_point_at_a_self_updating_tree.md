---
name: feedback_hooks_must_point_at_a_self_updating_tree
description: hook とスケジューラを人が編集する作業ツリーに向けると main の改修が届かない。誰も編集しない自己更新ツリーを別に立てて向ける
metadata:
  type: feedback
---

**hook とスケジューラタスクの実行パスは、人が編集する作業ツリーに向けてはいけない。**
向けると feature ブランチ停泊や未コミット差分でツリーが古いまま固まり、
**main にマージした改修が1つも届かなくなる**。

2026-09-03〜09-06 に実際に起きたこと（このPC）:

- 共有ツリー `~/Downloads/orgiast-claude-rules` が feature ブランチに停泊し、
  main から **68コミット遅れ**、未コミット168ファイル
- `~/.claude/settings.json` の hook 22件がこのツリーの `tools/` を直接指していた
- **9/3 に main へ入れた PR #244 / #245 / #247 が3日間まったく効かなかった**
- 手渡しゲートの台帳は9/4以降 passed 35件が全部 `stop_hook_active`（無判定）で、
  `bypassed` の記録はゼロ。違反率は 75.5% → 80.8% に悪化した
- **この問題を直す自己更新の仕組み（#257）自体が、古いツリーには存在しなかった**

## 解決の形

**誰も編集しない main 専用の worktree を立てて、そこへ向ける。**

1. `git worktree add --detach C:/Users/uers/orgiast-main origin/main`
2. `settings.json` の hook パスを一括置換（表記が3種類あるので注意。下記）
3. `permissions.allow` の該当エントリを**複製**して新パス版を足す（旧パスは消さない）
4. 常設ツリーを毎時 `fetch` + `reset --hard` + `clean -fd` するタスクを登録
   （誰も編集しないので破壊的コマンドが安全に使える）
5. **スケジューラタスクも同じ問題を持つので必ず確認する**

## 落とし穴

- **settings.json のパス表記は3種類ある**: `C:/Users/...`（スラッシュ）、
  `C:\Users\...`（JSON エスケープ）、`C:\\Users\\...`（PowerShell 用の二重）。
  長い表記から順に置換しないと壊れる。置換後は必ず `JSON.parse` で妥当性を確認する
- **`permissions.allow` と hook パスは別物**。allow は許可パターンなので旧パスを消さず、
  新パス版を足すだけにする（旧パスの実行も当面残るため）
- **スケジューラタスクは1タスクに複数アクションを持つ**。`$_.Actions[0]` だけ見ると
  見落とす。実例では `OrgiastMorningBatch` の4アクション中3つ、
  `OrgiastNightlyBatch` の3アクション中2つが古いツリーを指していた
- `nightly-bootstrap.ps1` 経由のタスクは `~/.claude/nightly-repo` を自己管理していて
  **安全だった**（main に完全追従）。`auto-session-repo` も自己更新されている。
  つまり自己更新の仕組みを持つツリーは問題ない。危険なのは人が編集するツリーだけ

## 破壊的な自己更新を仕掛ける前に必ず確認すること

main の自己更新は `git reset --hard` + `git clean -fd` を実行する。
**これを人が編集するツリーに向けると、未コミットの作業が復元不能に消える。**
実行前に必ず次を確認する。

- そのツリーで**生きているセッションがあるか**。
  `find ~/.claude/projects -name '*.jsonl' -newermt '10 minutes ago'` で数える。
  実例では13セッションが動いていて node プロセスが70個あったため、**実行を見送った**
- 未コミットファイルのうち**本当に未マージなものはどれか**。
  実例では追跡外32本のうち **29本は既に main に同名で存在**していた
  （ツリーが古くて取り込めていなかっただけ）。真に未マージは3本だけだった
- 消す前に**必ず退避**する。`git stash` は追跡外を拾わないのでファイルコピーで取る

関連: [[feedback_concurrent_sessions_share_worktree]]
/ [[feedback_stop_hook_active_makes_the_gate_a_one_shot]]
/ [[feedback_never_present_a_guess_as_a_conclusion]]

## 索引の要約
- hookとスケジューラは自己更新ツリーに向ける。人が編集するツリーだと改修が届かない(実例:3日間68コミット遅れ)
