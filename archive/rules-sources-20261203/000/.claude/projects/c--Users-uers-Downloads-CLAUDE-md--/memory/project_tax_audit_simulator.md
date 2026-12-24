---
name: project-tax-audit-simulator
description: "税務調査シミュレーション（aujust 業務OS の /tax-audit モジュール、PR #119）。freee仕訳CSV+Drive証憑→19ルール指摘→税理士回答→判例付き否認判定。2026-09-27 v1 実装完了・本番反映は kim の1クリック待ち"
metadata:
  node_type: memory
  type: project
  originSessionId: 9cc98982-0512-4c3e-b8c4-3568fcc4c659
  modified: 2026-10-02T12:46:54.551Z
---

# 税務調査シミュレーション v1（aujust-sales-automation `/tax-audit`）

kim 依頼 2026-09-27「freee と Drive を見て実際の税務調査と同じ指摘→税理士回答→判例を踏まえて否認判定できるアプリ」。
業務OS 拡張路線（新アプリを作らない）に従い aujust に追加。PR #119 feat/tax-audit → cost-opt-haiku。

## 構成（正本はコード。ここは設計判断だけ）
- 仕訳: Drive `1c3XZMdq…` の最新 `freee_journals_*.csv`（DwD kim）。DB の freee_journal_lines は使わない（cost-opt-haiku に無い）
- 証憑: Drive `files.list fullText contains` を default user + kim の2クライアントで検索。事前インデックスなし
- ルール 19 本（R04 欠番）は決定論、LLM は「調査官の質問」（詳細ページ開時にオンデマンド・Haiku）と「否認判定」（ボタン押下時・JUDGE_MODEL・tool_use JSON・A〜D＋否認確率）だけ
- 判例・通達 23 件は `src/lib/tax-audit/case-law.json` 固定。モデルに判例名を生成させない（slug 以外は除外）。3件を Web 検証で訂正済み（残波事件 高裁 H29.2.23・報酬部分は敗訴／功績倍率判決は一部勝訴／インボイス経過措置は令和8年度改正で 80→70→50→30% の段階化）。通達・条文 11 件は未検証で `verified:false`
- 実行は段階化: ルール段階（約 8 秒）→ `evidence_pending` → `continueTaxAudit` を 30 件ずつクライアントが連続呼び出し（1回約 6 秒、JSONB CAS ロック）。Vercel 60 秒制限対策
- migration は **0070_tax_audit.sql**（0069 は seisaku_sheet_sync と衝突したため改番）

## 実測（2026-09-21 出力の CSV、FY2026）
仕訳 9,500 行 → 指摘 約 2,000 件。R15（個人的支出）が閾値調整後も 151 件で最大（楽天 3 万円以上が大半）。R10 役員・関係会社 14.5M、R13 高額仕入の証憑 92 件。

## 状態（2026-09-27）
- レビュー 5 巡（code-review skill）で 21 件修正、テスト 171 件 pass、CI 緑
- **auto mode classifier が拒否**: `pr-merge.mjs`（Merge Without Review、レビュー記録コメント後も拒否）、`apply-mig-0070.ts`（Production Deploy）。デスクトップ `税務調査アプリ_本番反映.cmd`（merge→migration→vercel --prod）を kim が1クリック
- 次: 本番で「新規調査を実行」→ /deploy-verify、R15 の残り誤検知（楽天）の扱い、通達 11 件の検証

## 本番反映・検証完了（2026-10-01）
- kim がデスクトップ .cmd を1クリック → PR #119 squash merge（f813aa3）→ migration 0070 適用 → Vercel 本番 Ready。ランチャの初回失敗は Write ツール製 .cmd の LF 改行、2回目は worktree に Windows 側 node_modules が無く tsx 不在（pnpm install で解決）
- Layer2（本番 Playwright、scripts/tax-audit-prod-verify.ts）: ログイン描画・判例 23 件・FY2026 実行（37 秒で done、指摘 425 件・想定追徴 17,783,059 円）・質問自動生成・回答保存→判定 B/45%（大竹貿易事件引用）・DB 件数 1/425/1/1 一致、すべて PASS
- 次: R15 の楽天 3 万円以上の扱い、通達 11 件の検証、税理士アカウント（ROLE）の閲覧権限設計

## 「経営」セクション分離・税理士アクセス（2026-10-02）
- kim「経営の人が混乱する」→ `/management`（経営ハブ）新設、サイドバー/モバイルを 営業／経営（営業とは別の機能）／その他 の3区分に。`/tax-audit/*` の URL は不変（PR #122 → cost-opt-haiku ff3460d、kim が `vercel --prod` で本番反映）。Vercel の git 連携は全部 Preview なので **マージしただけでは本番に出ない**（[[feedback_aujust_vercel_main_clobbers_prod]]）
- 税理士 臼井さん senkohanabi2@gmail.com を許可リストへ: 正本はアシスタントシート「ログイン許可リスト」(`1kQnFUMIN8Ap1YJtnm6Lvu15SaZ0d2Po7beSbvZdy4-M`、列 email/role/name/updatedAt、role=アシスタント) に行追加 → `scripts/sync-staff-from-sheet.ts` 即時実行で staff_members 反映（DB 直挿入は夜間同期で失効）
- ログイン画面は「Google でログイン」を全員向け主導線に（PR #125 → f50a418、本番反映は kim 待ち）。個人 Gmail が「組織内でのみ利用可能」で弾かれるなら GCP project `aujust-sales-automation`（所有 seisaku-team@orgiast.jp）の同意画面を External 化（API 不可・コンソールのみ・種別は未確認）。[[feedback_google_login_for_gmail_always]]
- 未決: 税理士に営業画面も見せてよいか（権限分けなし。NG なら「税理士」ロールで経営以外を隠す改修）
