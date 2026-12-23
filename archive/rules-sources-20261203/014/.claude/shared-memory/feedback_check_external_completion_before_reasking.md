---
name: feedback_check_external_completion_before_reasking
description: kim に「済みましたか？」と聞き直す前に、完了通知メールを全受信アカウント（特に seisaku-team@）で照会する。kim-inbox の未回答は未完了の証拠ではない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f04d6d57-dd0a-4113-8e47-870ec5381a95
  modified: 2026-11-12T10:02:35.453Z
---

2026-11-12 実害: ソニー損保の継続期限を kim-inbox に積んだ。kim は 09:40 にWebで継続し、完了メールは seisaku-team@ に届いていた。Claude は kim-inbox の answer が空なことだけを見て「期限切れ・継続済みか？」と聞き直し、kim に「なぜキャッチできないのか」と指摘された。前日の検索も kim@ だけで、通知先の seisaku-team@ を見ていなかった。

**Why:** 外部の状態は直接照会で判定する（ログ不在≠外部不在）。業者通知はほぼ seisaku-team@ に届く（ソニー損保・車検・予約など）。

**How to apply:**
- 期限付きの手続き（保険・支払い・予約・納品）の完了確認は、聞く前に `gmail-search.mjs --user seisaku-team@orgiast.jp` と `--user kim@orgiast.jp` の両方で業者名・「完了」を検索する。
- kim-inbox に積む ask は、完了メールが出るものなら `--done-when-gmail "<user>|<query>"` を付ける（自動クローズ。PR feat/kim-inbox-done-when-gmail）。
- 関連: [[feedback_prove_necessity_before_asking_user]]
