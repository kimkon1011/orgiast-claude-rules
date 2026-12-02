---
name: feedback_tanom_ai_deploy_source_is_local_tree
description: AI代行堂(tanom-ai)の本番は vercel CLI でローカル作業ツリーから出す。2026-10-23 に master から再デプロイして旧ブランド「タノムAI」に退行した事故と復旧手順
metadata:
  node_type: memory
  type: feedback
  originSessionId: f097d6ec-6eae-4b8a-bcc0-a7c20b42bacd
  modified: 2026-10-23T07:29:28.362Z
---

**事故（2026-10-23 13:17）**: 別セッション（Next.js 16.4.1 脆弱性更新、PR #2 を master に squash merge）が scratchpad の clean checkout（master）から `vercel --prod` した結果、ai-daikodo.com が **旧ブランド「タノムAI」・/blog /uses /interview /sitemap.xml 無し** の状態に退行した。本番の実体は 2026-07〜08 にローカル作業ツリー `C:/Users/uers/Downloads/CLAUDE.md配布/tanom-ai` から CLI デプロイした未コミット分だったため、git だけ見ると「本番＝master」に見えて気付けなかった。

**復旧（2026-10-23 16:30）**: ローカル作業ツリーを全コミット（ff0c797）→ origin/master をマージし next を 16.4.1 に揃える（44670b2）→ `npm run build` 成功 → `vercel --prod --yes --cwd <ローカル> --scope team_mcDbtkmTnHMubAnspR7qugEY` → master へ fast-forward push。以後 **git master ＝ 本番** が成立。

**Why:** 本番の正本が git に無いと、セキュリティ更新などの「正しい作業」が本番を壊す。退行は見た目（ブランド名）に出るのに Claude のログだけでは検知できなかった。

**How to apply:**
- tanom-ai のデプロイは必ず `vercel --prod --yes --cwd "C:/Users/uers/Downloads/CLAUDE.md配布/tanom-ai"`（ローカル作業ツリー、master と一致させてから）。scratchpad の clean checkout から出す前に `git status --short` で未コミット分が無いことを確認する。
- 他リポでも「vercel ls の最新本番が CLI デプロイ」の場合、git HEAD ＝ 本番とは限らない。デプロイ前に本番 HTML の `<title>` と主要パスの 200/404 を控え、デプロイ後に比較する（本セッションで実測: title が タノムAI→AI代行堂 に変わって発覚）。
- キャンペーン期間は `lib/config.ts` の `TRIAL.start/end/periodLabel`、`isTrialActive()` で終了後は自動非表示（ISR 1h）。期間変更は config 1箇所＋ `assets/OPERATION_MANUAL.md` の3箇所。
- 関連: [[project_tanom_ai]]
