---
name: feedback-give-procedure-in-session-chat
description: kim が「このセッションでやる」と言った外部アカウントの更新手順（seisaku-team@ の DeepSeek チャージ等）は、Discord DM ではなくそのセッションのチャットに書いて渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0c1acc2f-c6e2-42b3-9e2b-3f154548121b
  modified: 2026-10-25T08:52:44.597Z
---

kim 2026-10-25:「このセッションで seisaku-team@orgiast.jp の更新もやるから手順はこちらにちょうだい。今後もそうして。」

**Why:** 通知（Discord DM）と作業セッションに手順が分かれると、kim がどこを見ればよいか分からない。kim が今いるセッションで手を動かすつもりなら、そのチャットに手順を書くのが一番手間が少ない。

**How to apply:**
- kim が会話中のセッションで外部アカウントの更新（チャージ・設定変更など）をするときは、手順をそのセッションの応答に全部書く。「Discord を見て」と別の場所へ回さない。
- 手順の各ステップに、開くアカウント（例: **seisaku-team@orgiast.jp**）を必ず書く（[[feedback-unattended-notify-bypasses-url-account-gate]]）。
- 終わったら Claude 側で API を照会し、反映を確認する（DeepSeek なら `/user/balance`）。
