---
name: feedback_session_split_without_asking
description: 目的ドリフト時に「区切るか続けるか」を user に聞いて止まらない。自分で区切り、新目的は next-session.md に書いて自動起動に乗せる
metadata:
  node_type: memory
  type: feedback
  originSessionId: a69c12a7-5339-413e-a58f-15492ca4d903
  modified: 2026-09-27T22:57:25.700Z
---

別目的の依頼が来たとき「ここで /session-close して新セッションで続けますか？」と聞いて止まってはいけない（kim 2026-09-28: 「ユーザーに聞かれないと進められない状況を改善してほしい」）。

**Why:** 1セッション=1目的の規律は「user に選ばせる」ためではなく継続性のため。聞いて待つ分だけ user の手作業（返事）が1回増え、最上位コスト違反になる。継続性は memory と next-session.md が担保するので、Claude が自分で判断してよい。

**How to apply:**
- 現目的が完了済みなら: 新依頼を `~/.claude/next-session.md` の「次の1件」に書き、自分で /session-close を実行し、後続セッション（next-session-launch / auto-session）に自動で拾わせる。user への質問はしない。
- 現目的が未完なら: 新依頼を next-session.md の TODO に積んで「積みました、今の目的を先に終えます」と1行だけ告げて続行。
- 「区切る／続ける」の二択を user に出すのは禁止。ドリフト検知 hook の文言は提案ではなく「区切りました」の報告に読み替える。

関連: [[feedback_minimize_user_work_absolute]] [[feedback_split_sessions_per_task]] [[feedback_claim_the_objective_before_working]]
