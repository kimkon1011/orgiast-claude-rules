---
name: feedback_stale_next_actions_point_at_already_fixed_incidents
description: next-actions.md / SessionStart hook の「明日の推奨アクション」は古いキャッシュを出すことがある。着手前に必ずライブ照会で現状を確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 22eb3238-8764-4d24-94e3-ffad05610197
  modified: 2026-09-24T09:58:54.028Z
---

SessionStart hook が出す「明日の推奨アクション」と `~/.claude/next-actions.md` は**夜間バッチ時点のスナップショット**で、しかも更新失敗時は数日前のキャッシュがそのまま表示される（hook 自身が「⚠️ この数値は …時点のキャッシュです」と出す）。**そこに並んでいる障害はすでに解決済みのことがある。**

**Why:** 2026-09-24 のセッションで「dunning-cron の Discord 403 を解消（タスク #41）」を目的に着手したが、実際には **2026-09-16 に解決済み**だった。表示元は 09-17 の失敗 run を見た 09-18 時点のキャッシュ。ライブ照会（Discord の `permission_overwrites` と `gh run list`）で 5 分で判明した。着手せず先に照会していれば目的選定自体が変わっていた。

**How to apply:** 推奨アクション／残TODO から目的を選ぶときは、**着手前に「その障害が今も起きているか」を一次ソースへ直接照会する**。

- GitHub Actions の失敗 → `gh run list --repo <owner/repo> --workflow=<file> --limit 8` で直近の成否を見る。success が続いていれば解決済み。
- 権限エラー(403/50001) → 権限そのものを読む（Discord なら `get_channel` の `permission_overwrites` で bot の allow ビット。`2048`=SEND_MESSAGES があるか）。
- 「もう課題一覧に無いか」も証拠になる（`open-work.md` を grep してタスク番号が消えていれば棚卸し済み）。

解決済みだった場合は「修正不要」と結論して、その根拠（run の成否・権限ビット）を1行で残す。ゲート系の教訓と同じで、**ログの型だけで判断せず現物を読む** → [[feedback_never_stop_on_a_question_that_needs_no_authority]] / [[feedback_max_automation_minimum_handoff]]

**残る注意:** cron が success でもレスポンスが `items:[]` なら送信パスは実行されていない。「エラーが出ていない」と「送信できる」は別物なので、権限ビット側で裏を取る。
