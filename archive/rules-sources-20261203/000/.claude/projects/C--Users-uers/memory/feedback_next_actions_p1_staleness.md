---
name: feedback_next_actions_p1_staleness
description: next-actions／タスク台帳の P1 は期限・案件日付で鮮度を確かめてから目的にする（期限切れが毎晩先頭に残る不具合あり）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 99ef75db-5a13-489e-98b9-d55285b426bf
  modified: 2026-11-28T21:23:04.517Z
  count: 9
  status: PROMOTED
---

next-actions.md の「推奨アクション」やタスク台帳（Discord/メール digest）の P1 は、期限超過が日数に関係なく +20 点され、何週間も先頭に残る（2026-11-19 実測: T-4619 外科病理学会 発送手配、期限 10/8 が 42 日後も1位）。

**Why:** 無人セッションがすでに終わった作業を目的に選び、1セッション分を浪費した。
**How to apply:** 着手前に `node tools/discord-task-exec.mjs --show <T-ID>` で期限を見る。期限を過ぎていれば、案件ID（YYMMDD＝開催日）と seisaku-team@ の Gmail（`tools/gmail-search.mjs`）で完了しているかを確かめる。済んでいれば `--done <ID> --memo <根拠>` で閉じ、読み戻す。根本修正（discord/mail-task-digest の top から期限切れ7日超を外し staleOverdue に分ける）は PR #2446 で 2026-11-20 04:33 JST に main へ着地済み。以後の夜間生成では期限切れ P1 は推奨から外れるはず。ただし next-actions.mjs は digest ログ（~/.claude/logs/discord-task-digest.log・mail-task-digest.log）の最後の JSON の top を読むだけなので、効果が出るのは毎朝 06:30 の OrgiastDiscordTaskDigest 実行後。06:30 前に再生成して T-4619 が残っても修正漏れではない（2026-11-20 05:00 実測、Windows テスト46件合格）。11/21 朝の next-actions.md に期限切れ7日超が1位で出ていたら、digest の出力（staleOverdue）と next-actions の読み取り元を疑う。教訓: 前セッションが Codex 完了を待たず終了し差分が未コミットで放置された → worktree の `git status` で拾える。2026-11-19 夜に T-5974（即日払い募集・Discord 根拠メッセージへの返信で担当が「対応完了」）と T-8400（雇用契約書・本人が受領返信し業務開始済み）も同じ手順で閉じた。Discord で完了を確かめるには、タスクの Discordリンクにある channel/message ID で `list_messages after=<message ID>` を読み、根拠メッセージへの返信を見る。2026-11-20 追記: PR #2446 の「期限切れ7日超を外す」では漏れる型がある。digest は前日のメッセージから「本日〜」系を拾い、期限＝投稿日にするので、**起票の時点で期限を1日過ぎている**（T-9162 起票11/16・期限11/15、T-9305 起票11/17・期限11/16、T-9719 起票11/20・期限11/19）。この3件が 11/20 朝の推奨の1〜3位をすべて占め、どれも Discord の後続投稿で完了・失効済みだった。対策案（未実装）: 期限 < 起票日 の「当日系」タスクは推奨から外し、根拠メッセージ以降の返信で完了を確かめてから出す。2026-11-23 追記: PR #2446 の後も、11/22 07:01 の推奨1位は T-0135（期限 9/8・75日超過・9/6 返信済み）だった。期限切れ7日超の除外が効いていない。原因は未調査（【夜間】Codex）。T-0135 は閉じた。T-6810（11/30 経理振込）は無人で選ばない。2026-11-29 追記: 推奨1位「雇用契約書」は11/25完了済み、2位 T-10897 は台帳も「完了」なのに推奨に出た（next-actions が完了状態を除外していない疑い）。digest top には期限11/25の T-10086 が11/28時点で残った（7日閾値未満の期限超過1〜6日が残る型）。T-10086 は --done 済み。修正は【夜間】Codex（12/2 05:27 以降）。関連: [[project_deadline_watch_kim_inbox_bloat]] [[project_p1_T8895_T6810_pending]]
