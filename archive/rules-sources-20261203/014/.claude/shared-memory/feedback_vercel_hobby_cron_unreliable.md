---
name: feedback-vercel-hobby-cron-unreliable
description: Vercel Hobby plan の Cron Jobs は best-effort 扱いで実運用には使えない。重要なルーチンは外部 cron か self-heal パターンで担保する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d566d817-3b80-4e8f-ac3a-fc4796216452
---

# Vercel Hobby plan の Cron は信頼できない

`vercel.json` の `crons` 設定は Hobby plan では **best-effort** 扱いで、実際にはほとんど発火しない。Vercel の docs では「Hobby は 2 cron / daily 制限」と書かれているが、実態は「設定は受け付けるが発火保証なし」。

**Why:** 2026-06-20 に学会協賛ナビでアンスロピック Routines から Vercel Cron に移行したが、6/20-6/22 の 3 日連続で発火 0 件 (curl 手動投稿のみ Discord 到達)。Vercel API でも cron 観測手段が乏しく、Hobby ではダッシュボードに cron history が出ないため失敗が見えない。

**How to apply:**
- 重要な定期実行 (Discord 通知 / Cron / Webhook) を Vercel Cron 単独に依存させない
- `vercel.json` cron は冗長 fallback として残してよい (発火すればラッキー、発火しなくても影響なし設計に)
- 主トリガーの候補:
  - **GitHub Actions cron** (public repo なら無料無制限・高信頼)。private は GHA 課金が要、未払いだとブロック
  - **Self-heal in-app パターン** (推奨)。middleware や全頁経由する endpoint で「今日まだ走ってないなら fire-and-forget で叩く」、 lock は Postgres ON CONFLICT 1 行 insert で atomic 化。外部依存ゼロ、PV があれば自動発火
  - cron-job.org / Easycron (第三者の無料 cron)
  - PC 常駐 (claude-pc 等) の node-cron — PC が落ちたら止まる
- 確実な発火が必要なら **Pro plan ($20/月) に upgrade** が結局シンプル
- 関連 [[project-gakkai-db]] (self-heal の具体実装)、[[feedback-credentials-never-reask-universal]] (cron token は過去から流用)

## 索引の要約
- GHA cron/self-heal
