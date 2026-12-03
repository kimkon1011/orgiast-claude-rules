---
name: reference-line-oa-group-invite-pending
description: LINE公式アカウントをグループに招待しても「招待中」で止まる時は、招待キャンセル→再招待を案内する。APIで招待はできない
metadata:
  type: reference
---

- 2026-10-28: kim のスクショで「株式会社ラハイナ」グループの招待中欄に AI代行堂 と オージャスト金(読取専用) が残っていた。2026-10-29 に DB を照会した結果、読取専用 OA が入っているのは別グループ「ラハイナ PJ」（groupId Ce6bf69d3eb641d86e4527779fee50404、10/29 まで受信あり）だった。「株式会社ラハイナ」の受信は0件で未参加。参加の判定は ~/.claude/checks/line-lahaina-kk-joined.mjs（channel_messages の subject 照会、exit0=参加）。接続情報は CLAUDE.md配布/aujust-sales-automation/.env.local。読取専用 OA のアクセストークンはローカルに無い（Vercel 側のみ）。
- 案内する手順: 招待中の OA を長押し→「招待をキャンセル」→「友だちを招待」から再招待。1回で済む。
- 再招待でも残るなら、その OA の Manager「設定→アカウント設定→機能の利用→グループ・複数人トークへの参加」を確認する。
- Messaging API にグループへ招待する手段は無い。参加の確認は summary API（GET /v2/bot/group/{groupId}/summary）で 200 か 404 かを見る。関連 [[reference-line-oa-renkei-bot]] [[feedback-external-state-recover-from-own-db-raw]]
