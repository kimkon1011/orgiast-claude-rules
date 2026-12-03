---
count: 2
name: feedback_auth_gated_app_deploy_needs_e2e
description: 全routeがログインへ307するアプリはHTTPステータスで本番反映を判定できない。認証済みe2eを本番URLへ向けるのが唯一のLayer2
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1a44c315-8b3d-476b-aa74-311cd405fd31
  modified: 2026-09-02T14:41:08.800Z
---

ログイン必須の Next.js アプリ（middleware が未認証を `/login` へ 307）では、**新しい route が本番に載ったかを HTTP ステータスで判定できない**。
存在する route も存在しない route も**同じ 307 → /login** を返すため、`curl -o /dev/null -w %{http_code}` は
デプロイ前後で一切変化しない。2026-09-02、aujust 見積管理 Phase2（`/deals/[id]/estimate`）で実測:
デプロイ**前**の本番（7日前の版・当該 route 未実装）が既に `307 → /login` を返していた。

**Why:** 「404 なら未反映、200 なら反映」という当たり前の判定が、認証ゲートのあるアプリでは成立しない。
ここで 307 を「route はある」と読むと、**古い本番を新しいと誤認して完了報告する**。

**How to apply:**
- 認証必須アプリの Layer2 は **認証済み e2e を本番 baseURL に向けて実行する**のが唯一の実描画確認。
  aujust では `playwright.config.ts` の `baseURL` 既定が本番 URL、`e2e/auth.setup.ts` が magic link で
  storageState を作るので、`npx playwright test <spec>.spec.ts` を打つだけで本番に当たる。
  **`.env.local` に `E2E_BASE_URL` が入っていないことを確認する**（入っていれば localhost に向いていて本番を見ていない）。
- **機能PRに付いてきた spec を、そのまま本番検証に使う**。#91 の `e2e/estimate-kanri.spec.ts` は
  「3セクションが実データ描画 / プレビューで差分表が出る / 書き込みはしない」まで書かれており、
  デプロイ検証用に新しく書く必要はなかった。実装PRを見たら**まず spec の有無を確認**する。
- **共有チェックアウトが本番ブランチより遅れていると、その spec がローカルに存在しない**（今回 8 コミット遅れで
  spec が無かった）。デプロイ用の clean worktree から **spec を1本だけコピーして実行し、実行後に消す**。
  共有ツリーに未追跡ファイルを置き去りにしない（別セッションが誤ってコミットする）。

関連: [[project_aujust_sales_automation]] [[feedback_aujust_vercel_main_clobbers_prod]]
[[feedback_concurrent_sessions_share_worktree]] [[feedback_execute_verify_before_done]]
