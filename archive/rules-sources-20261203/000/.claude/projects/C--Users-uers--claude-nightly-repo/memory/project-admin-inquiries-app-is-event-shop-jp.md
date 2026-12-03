---
name: project-admin-inquiries-app-is-event-shop-jp
description: 営業アプリの app_feedback に届く /admin/inquiries/* の投稿元アプリは event-shop.jp（Vercel ホストだが kimkon1011 のチーム/ドメイン一覧に無い＝別アカウント所有）。2026-10-09 停滞セッション再開で投稿スクショのブラウザURLから特定。未対応の宛先判定表つき
metadata:
  node_type: memory
  type: project
  originSessionId: fb3511aa-3dd9-459c-8da4-bcafff0cad45
  modified: 2026-10-08T18:10:38.968Z
---

# /admin/inquiries アプリ = event-shop.jp（別 Vercel アカウント）

**特定方法（2026-10-09）**: 営業アプリの Supabase `app_feedback` の該当行 c94a5c57 の `screenshot_path` 画像を `feedback-screenshots` バケット（service role で download）から取得して Read したところ、ブラウザバーに `event-shop.jp/admin/i...` が写っていた。

**確定事実**:
- `www.event-shop.jp` の CNAME は `cname.vercel-dns.com`（Vercel ホスト）。apex A は無し。
- ドメイン NS は `dns01/dns02.muumuu-domain.com`（ムームードメイン）。
- `vercel domains ls`（kimkon-s-projects）に event-shop.jp は無く、`vercel teams ls` も kimkon-s-projects のみ → **別アカウント/別チーム所有**。`gh repo list` 全件（kimkon1011 16件 / seisaku-team-org 5件）にも該当リポジトリ無し。
- 営業リポ `src/app/actions/quote-requests.ts` のコメント「Webhook は複数の外部サイト(イベント百貨店/event-shop.jp 等)から届く」→ event-shop.jp は営業アプリへ見積依頼を送る外部サイト。

**app_feedback 未対応12件の正しい宛先（2026-10-09 ライブ確認）**:

| 宛先 | page_path の形 | 該当行 | 修正可否 |
|---|---|---|---|
| 営業アプリ本体（aujust-sales-automation） | `/dashboard`, `/customers/*` | 73f35da5(案件重複), b82969df(アイミツ失注), 1d4a5d1f(MTG見積) | 可 |
| 購買部アプリ（purchasing-management-app / kimkon1011） | `/cases/*`, `/help/【購買部】*`, `/requests/self-purchase` | a55430c9, f789fe33, e5d49cf9, d5d7d572, eaae9ad8, 0a1b8cd9 | 可 |
| event-shop.jp（別アカウントの Vercel） | `/admin/inquiries/*` | eae6dd66, c94a5c57, 717c88b0, a8da874f | 不可（要アクセス/外注先） |

**Why**: iter59〜69 は「営業未対応11件は全部 `/admin/inquiries` 別アプリ分で営業リポでは直せない」という誤前提で保留し続けた。実際は 9 件（営業3＋購買部6）は kim のリポジトリで直せる。誤前提のせいで autopilot が実装可能な残件を持ちながら pause し続けた。

**How to apply**:
- 未対応を選ぶ前に必ず page_path で宛先を判定する。`/admin/inquiries` 以外を「別アプリ分」と一括りにしない。
- event-shop.jp の修正は別アカウントの Vercel にあるため、kim に「event-shop.jp のリポジトリ/アカウントのアクセス」または「外注先への依頼」を1問で確認する。
- 購買部アプリの修正は purchasing-management-app（kimkon1011、Vercel kimkon-s-projects）で行う。営業リポではない。
- 関連: [[project-app-feedback-table-shared-across-apps]] [[project-booth-feedback-ledger-stale]] [[project-autopilot-headless-cost-enforce-blocks-verify]]
