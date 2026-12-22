---
name: project-exhibition-overlap-checker
description: 展示会かぶりチェッカー（出展予定の展示会と同日程・同地域・同ターゲットのイベントを警告し、かぶりの少ない代替展示会を提示する Web サービス）。2026-10-22 kim 依頼。リポ kimkon1011/exhibition-overlap-checker、配備先 Cloudflare Workers（seisaku-team@ 名義・初回 wrangler login 待ち）
metadata:
  node_type: memory
  type: project
  originSessionId: 6e3e4117-a0c9-47e3-9bae-db47dc18ebb1
  modified: 2026-11-04T12:16:40.863Z
---

**何か**: kim が 2026-10-22 に依頼。背景は 2026-10 の出展（東京ミッドタウン）が ad:tech tokyo 2026（10/21〜23・来場 16,200 人）と重なり来場が少なかったこと。移管前提ルール（[[handover-ready-projects]]）の初適用プロジェクト。

**場所**
- ローカル: `C:/Users/uers/Downloads/exhibition-overlap-checker`（Next.js 15 App Router + TypeScript + Tailwind、DB なし、データは `data/events.json` 110 件・`data/taxonomy.json`）
- GitHub: `kimkon1011/exhibition-overlap-checker`（private、**kimkon1011** で開く）
- 配備: Cloudflare Workers（@opennextjs/cloudflare、Worker 名 exhibition-overlap-checker）。`npm run deploy`（scripts/deploy.mjs）が wrangler login → build → secret put（.env.local の feedback 3 値）→ deploy を一括実行。デスクトップに「展示会かぶりチェッカー Cloudflare配備 (seisaku-team@orgiast.jp でログイン)（ダブルクリック）.cmd」あり
- 判定ロジック: `src/lib/overlap.ts`（純関数・node --test 17 件）。かぶり度 = ターゲット類似度(Jaccard) × 地域係数 × 規模係数 + 同会場 10

**状態（2026-11-04）**: **本番公開済み** https://exhibition-overlap-checker.vercel.app （Vercel kimkon-s-projects/exhibition-overlap-checker、kim 指示で Cloudflare から切替。理由は [[deploy-where-authenticated-no-user-login]]）。トップ・共有 URL 200、feedback 実投稿成功（DB なしのため read-back なし）、Playwright 本番合格、HANDOVER.md/README に本番 URL 記入（3bb2d94）。feedback-apps.json（PR #979）と feedback-zero-registry.json（PR #1514）登録済み。Vercel の Git 連携は切断（push で自動デプロイさせずゲートを通す運用。再配備は `vercel --prod --yes --cwd <dir>`）。Cloudflare 用 scripts/deploy.mjs は任意の移行先として残置、デスクトップ .cmd は削除済み。kit 1.1.0 は DB なしだと画像 2 枚以上が 503（HANDOVER.md 記載）。

**データ更新の運用**: スプレッドシート → CSV → `npm run import:csv -- <csv>` → `npm run validate` → push（HANDOVER.md に手順）。来場者数ありは 27 件、関東偏重（88 件）。J-messe の機械取得は未実装。

**How to apply**: 改修依頼が来たら Codex に `--cwd` 指定で渡す。配備後に HANDOVER.md の本番 URL と Cloudflare 行を更新する。関連: [[account-ownership-per-resource]]
