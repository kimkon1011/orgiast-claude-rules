---
count: 2
name: feedback-gakkai-inbox-runs-on-vercel-not-actions
description: 学会獲得アプリの受信メールcronは2026-09-15以降 pg_cron→Vercel /api/cron/inbox で動く。.github/workflows/cron-inbox.yml の env は本番に効かない
metadata:
  node_type: memory
  type: feedback
  originSessionId: f8ed7908-0690-4966-8fab-cb7c443943d1
  modified: 2026-10-17T08:40:48.120Z
---

aujust-gakkai-automation（[path] から Supabase pg_cron（gakkai-inbox-poll、JST7-19時15分毎）が Vercel `/api/cron/inbox` を叩いて動いている。GitHub Actions の cron-inbox.yml は手動用で、そこに書いた env（INBOX_AUTHOR_NAME 等）は本番では効かない。

**Why:** 移管時に Vercel へ env が移らず、2026-09-15〜10-17 の約1か月、(1) 下書きの名乗り・署名が申込担当者名になり、(2) 齋藤涼子宛の「下書き作成／要人間対応」Discord 通知（channel 1382689345106083922、[REDACTED] 1526064552134053948）が完全停止していた。自動化修正点シートの症状から逆算して発覚。

**How to apply:**
- この app の挙動を env で変える／env 起因を疑う時は `vercel env ls production`（project aujust-gakkai-automation、scope cr-6868s-projects）を見る。Actions の yml を根拠にしない。
- 必須の値はコード側に既定値を持たせる（2026-10-17 に作成者=齋藤涼子・メンションID をコード既定化済み）。
- GitHub Secrets にしか無い値を Vercel へ移すには、一時 workflow で `vercel env add` を実行し、終わったら workflow と VERCEL_[REDACTED] を削除する（2026-10-17 実績）。
- 関連: [[project-gakkai-app]]