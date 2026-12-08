---
name: feedback-distribution-reaches-which-repo
description: 配布が届かない時に見る3点。定期タスクが見るリポジトリは ~/ ではなく Downloads 側のことがある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-08-30T11:21:49.573Z
---

配布物（`tools/*`）を更新したのに端末で効かない時、コードを疑う前にこの3点を実測する。

## 1. 定期タスクが**どのリポジトリ**を見ているか
このPCには **2つのチェックアウトが併存**する:
`~/orgiast-claude-rules` と `~/Downloads/orgiast-claude-rules`。

`OrgiastNightlyBatch`(03:00) と `OrgiastFleetPoller`(03:15) はどちらも
**`C:\Users\uers\Downloads\orgiast-claude-rules\tools\...` を指していた**（2026-08-30 実測）。
一方 `onboarding-sync.mjs` の同期先は `path.join(home,'orgiast-claude-rules')` に
ハードコードされており、**Downloads 側は誰も更新しない**。

実害: `nightly-batch.ps1` には新ブロックが入っているのに、そこから呼ぶ
`interaction-rollout.mjs` が Downloads 側に存在せず、`skip:ファイルなし` で
毎晩無言で空振りする状態だった。

確認コマンド:
```
(Get-ScheduledTask -TaskName 'OrgiastNightlyBatch').Actions | % { $_.Arguments }
```
→ **-File のパスを必ず読む。`~/` だと決めつけない。**

## 2. 自己修復に循環が無いか
配布を直す道具（`onboarding-sync.mjs`）自身が、更新できないPCには届かない。
**毎回 raw から取り直される要素（インストーラ）だけが循環を破れる。**
リポジトリ内のツールで自己修復させようとすると必ず詰む
（[[feedback_self_heal_chain_must_not_be_circular]] の実例）。

## 3. 失敗が握り潰されていないか
`try { git pull } catch {}` で失敗を飲むと、skills配布・hook登録だけ成功表示になり
**正常に見えたまま配布だけ死ぬ**。結果は必ず1行で明示させる
（成功/フォールバック/全滅の3値）。
[[feedback_distributed_tooling_silent_noop]] [[feedback_exit_zero_hides_nightly_batch_failure]]

## 検証のしかた
「クリーンなPC」だけで確認して終わらせない。**汚れた作業ツリーを実際に作って**
2回連続で実行する。1回目だけの確認では、自分が書いたファイルを次回
「人の変更」と誤認して凍結する類の不具合を取り逃す（実測で除外が2件→55件に膨張）。

関連: [[project_interaction_time_reduction]] [[feedback_distributed_script_cache_and_versioning]]
[[feedback_test_upgrade_path_not_just_fresh_install]]

## このPCで「どのタスクがどのツリーを見ているか」（2026-08-31 実測）
`Get-ScheduledTask` の Actions を読むのが唯一の確実な確認手段。コードやドキュメントからは分からない。

- `OrgiastAutoSession` / `OrgiastAutoSessionVerify` → `~/.claude/auto-session-repo`
- `OrgiastNightlyBatch` → **`~/Downloads/orgiast-claude-rules` を直接**（＝停泊すると凍結する）
- `OrgiastFeedbackIntakeFast` / `OrgiastFleetPoller` / `OrgiastBoothFeedbackIntake` / `OrgiastPlaudToTldv` ほか
  → いずれも `~/Downloads/orgiast-claude-rules` を直接

**同期して実行する `tools/nightly-bootstrap.ps1`（`-Target <相対パス>` を受け、
origin/main へ reset してから実行する）が既にあるのに、どのタスクからも呼ばれていない**。
main へマージしただけでは夜間には届かない。マージ後は必ず
「そのタスクが実際に見ているツリー」に新しいコードが入ったかを確認する。
[[feedback_sync_reports_success_while_frozen]]
