---
name: deploy-where-authenticated-no-user-login
description: 初回ログイン・OAuth 同意が user に残るなら、認証済みの基盤（Vercel 等）で先に公開して user の操作をゼロにする。Cloudflare 優先ルールより user の手間ゼロが上（kim 2026-11-04 厳命）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6e3e4117-a0c9-47e3-9bae-db47dc18ebb1
  modified: 2026-11-04T10:59:18.196Z
---

新規アプリの配備で「初回の wrangler login だけ kim に」と残すのは禁止。Claude 側で認証が済んでいる基盤（このPCは Vercel = kimkon1011）があるなら、そこへ先に本番公開し、Cloudflare への移行は Claude 側で認証が済んで user 操作なしでできる時に行う。

**Why:** 2026-10-22 の展示会かぶりチェッカーで、ONBOARDING §1.10.1（Cloudflare 優先・user 操作は初回 wrangler login のみ許容）を根拠に Cloudflare 配備を選び、kim にデスクトップ .cmd のダブルクリック（Cloudflare ログイン）を残した。結果 13 日間未公開のまま止まり、2026-11-04 に kim から「Claude Code の短期的な効率のために user が犠牲になってはいけない。徹底して user の手間をかけないよう Claude が準備しろ」と指摘。認証済みの Vercel で 0 操作で公開できたのに、ルールの字面を優先して user に回した部分最適だった。

**How to apply:**
- 配備先を決める前に `vercel whoami` / `wrangler whoami` / `gh auth status` で「今この PC で認証済みの基盤」を実測し、user 操作ゼロで公開できる先を優先する
- Cloudflare 優先（§1.10.1）は「認証が済んでいる前提」の推奨。初回 OAuth が要る時点で例外条件（理由 1 行を HANDOVER.md に書く）
- 「user の操作は 1 回だけ」と書きたくなったら、その操作を Claude 側で消せる経路（認証済みの別基盤・既存トークン・API）を先に試した記録を手間監査に書く
- 関連: [[handover-ready-projects]] [[project-exhibition-overlap-checker]] [[account-ownership-per-resource]]
