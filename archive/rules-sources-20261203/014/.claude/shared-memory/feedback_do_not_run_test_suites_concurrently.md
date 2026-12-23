---
name: feedback_do_not_run_test_suites_concurrently
description: 全テストとガード検証を同時実行すると資源競合で偽の失敗が出る。逐次実行で消える失敗を実バグと誤診しない
metadata:
  type: feedback
---

**重いテストスイートと別の検証スクリプトを同じコマンドで連続／同時に走らせない。**
資源競合で**実際には存在しない失敗**が出る。

2026-09-24 実害: 新機能の検証で次を1コマンドにまとめて実行した。

```
node --test tools/*.test.mjs        # 3000件超、10分以上かかる
node tools/selftest-guards.mjs      # 上と同時に走る形になった
```

結果 `selftest-guards` が **exit 1・出力なし**で落ち、実バグを疑って切り分けを委譲した。
**逐次実行し直したら ALL PASS 68/68。** コード原因はゼロだった。
切り分けに1本のサブエージェント（約78k tok・16分）を費やした。

## How to apply

- **重いスイートと他の検証は必ず別コマンド・逐次で実行する**。
  1回にまとめるのは軽い read-only の調査だけにする
- 失敗が出たら、**実バグと決める前にまず単独で再実行する**。
  出力が空のまま exit 1 は、コード原因より資源競合・タイムアウトを先に疑う
- 落ちたテストを切り分けるときは、**`origin/main` の素の状態で別 worktree を作って
  同じテストを流し、同一テスト名・同一エラーで再現するかを見る**。
  これが pre-existing と新規失敗を分ける唯一確実な方法
  （2026-09-24 の実測では 8件すべて pre-existing で、新機能由来はゼロだった）
- 名前が回ごとに変わる失敗は flaky を疑う。対象ファイルが `git diff origin/main` に
  出てこないなら、そのコード由来ではない

関連: [[feedback_health_signal_is_self_report_not_exit_code]]
/ [[feedback_never_present_a_guess_as_a_conclusion]]

## 索引の要約
- 重いテストと別検証の同時実行は偽の失敗を生む。逐次で再実行してから実バグを疑う。切り分けはorigin/mainのbaseline比較
