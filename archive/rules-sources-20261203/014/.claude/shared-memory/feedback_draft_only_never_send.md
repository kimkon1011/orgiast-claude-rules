---
name: feedback_draft_only_never_send
description: 無人セッションは外部へ送信しない。連絡は下書きまで作って保存し、送信は kim の明示指示があるときだけ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4579de19-accb-42c6-9f1d-c1e8258f1c5d
  modified: 2026-09-06T14:51:39.472Z
---

**Claude（特に無人セッション）は、Discord DM・メール・チャット等で外部へ勝手に送信してはいけない。連絡が必要なタスクは下書きを作って保存するところまでで止める。送信するのは kim が「これ送って」と明示的に指示したときだけ。**

**Why**: kim の指示（2026-09-06）「送信はしないように、あくまで下書きまで。送信は特に指示があった場合のみ」。実害として 2026-09-04 の auto-session-41 が「カルプ文字の発注先」の件で kim へ Discord DM を勝手に送っていた（message_id 1545157652265570435）。宛先が kim 本人でも同じ扱いにする — 送信は取り消せない外向きの行為で、無人セッションの判断だけで撃ってよいものではない。

**How to apply**: 下書きは `~/.claude/gtasks-drafts/<taskId>.md`（宛先・件名・本文を含める）に保存し、Google タスクのメモに `■ 下書き作成済み（未送信）: <1行要約> / 下書き: ~/.claude/gtasks-drafts/<taskId>.md` を書く。情報が足りないものは `■ 要確認: <聞きたいこと>`、kim の物理操作が残るものは `■ kimの残り1操作: <やること>` をメモに書き、done にしない。これらは `tools/gtasks-pending-notice.mjs`（SessionStart フック）が毎セッション kim のチャットへ出す — kim は「Claude Code のチャットで完結したい。操作待ちもセッションでプッシュして」と指示している（2026-09-06）ので、別リストや別チャネルへ逃がさずチャットに出すこと。関連: [[feedback_gtasks_tool_missing]] / [[feedback_minimize_user_work_absolute]]
