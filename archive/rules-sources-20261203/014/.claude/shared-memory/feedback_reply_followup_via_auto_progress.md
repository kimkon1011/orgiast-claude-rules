---
name: feedback-reply-followup-via-auto-progress
description: 社外へ送った後の「相手の返事を拾う」はセッション cron ではなく auto-progress --start-when ＋返信検出スクリプトで永続化する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2f274672-f419-4507-9021-41d37ab259f7
  modified: 2026-11-12T08:40:26.493Z
---

社外メール送信後の返信追跡は、セッション限定の CronCreate だけに頼らず、`auto-progress.mjs --start-when "node ~/.claude/checks/<件名>-reply.mjs"`（返信が来たら exit 0）＋ `--next-claude` で永続化してからセッションを閉じる。

**Why:** 2026-11-12 JACE 尼子さん宛送信後、kim「返信もちゃんと放置せずに拾ってね」。セッション cron は閉じると消える。outbound-reply-chase.mjs --add は exit 2（原因未特定）で使えなかった。auto-progress は next-claude に「送信」「返信案」等の社外送信を想起させる語があると「社外送信は登録できません」で拒否する。
**How to apply:** next-claude は「返事を読み・カレンダー登録・要約して kim-inbox に ask」までに留め、送信の語を入れない。チェックスクリプトは gmail-search.mjs で `from:<相手ドメイン> after:<送信日>` を kim@ と seisaku-team@ の両方照会。登録後に手動実行して exit 1 を確認する。

関連: gmail-draft.mjs --send は 2026-11-12 まで compose トークンで threads.get を呼び 403 で全送信不能だった（PR #1941 で修正）。「処理に失敗しました」の汎用エラーは fetch をラップしたトレースで原因を特定する。[[feedback-recheck-slots-before-send]]
