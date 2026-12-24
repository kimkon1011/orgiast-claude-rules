---
name: project-proni-sync-blocked-by-missing-db-url-secret
description: "PRONI(アイミツ) Messages 同期は コード修復済み(PR #114 a113d05)だが repo secret SUPABASE_DB_URL 不在で DB Migrate が失敗し migration 0067/0070 が未適用のまま停止している"
metadata: 
  node_type: memory
  type: project
  originSessionId: bdfb533d-d42b-40ba-a84c-27d476d5f9b4
  modified: 2026-09-21T17:56:21.598Z
---

# PRONI Messages 同期の停止は「DBマイグレーション未適用」が真因（2026-09-22 実測）

`kimkon1011/aujust-sales-automation` の PRONI 同期障害は、**スクレイパーのコードではなく DB スキーマ**が原因。

- 症状（09-18/09-19 の leads sync）: タブURLが `imitsu.jp/mypage/supplier/high-priority-matchings` へリダイレクト → 全タブ scrape 失敗 → `upserted 0/0` → exit 1。
- コード側は **PR #114 `a113d05`**（2026-09-20T04:07:05Z「fix: PRONI要返信を継続的に自己修復」）で修復済み。leads sync は 09-20T23:20Z に `upserted 236/236` で復旧。
- ただし **`DB Migrate` が `##[error]SUPABASE_DB_URL secret が未設定です` で失敗**し続けており（run 35488324718 / 09-11・08-27 も failure）、
  `supabase/migrations/0067_proni_messages.sql` / `0070_proni_self_healing.sql` が**本番未適用**。
  `gh secret list` 実測14件に `SUPABASE_DB_URL` が無い（`SUPABASE_SERVICE_ROLE_KEY` / `NEXT_PUBLIC_SUPABASE_URL` はある）。
- 帰結: `.github/workflows/proni-messages.yml` は 2026-09-20 に **8/8 失敗**。PRONI 案件は手動確認頼り＝売上直結の取りこぼしリスク。

**Why:** 同期失敗を「コードの問題」と決めつけると、直っているコードを何度も調べ直して真因（secret 1件の欠落）に到達しない。
「コードは緑・DBは赤」を別系統で照会すれば1回で分離できる。

**How to apply:**
- 調査は Claude 側で完結する: `gh run list -R kimkon1011/aujust-sales-automation --limit 15` → 失敗は `gh run view <id> --log-failed`
  → `gh run list --workflow="DB Migrate"` と `gh secret list` を**別系統として**確認。
  **name を持たない workflow はファイル名で引く**（`--workflow="PRONI Messages"` は失敗、`--workflow="proni-messages.yml"` で引ける）。
- 復旧は Claude 側1手順（secret `SUPABASE_DB_URL` 投入 → DB Migrate 再実行 → proni-messages 再実行で緑確認）。値は Vercel/Supabase から復元でき **kim の手作業は 0**。
  ただし**本番DBへの migration 適用は不可逆**なので既存承認範囲の外。実行前に承認を取る。
- 詳細と修正方針 (A)(B)(C): `docs/proni-sync-troubleshoot-route.md`（PR #506 / 535584c4 で origin/main にマージ済み）

関連: [[feedback-never-trade-dev-quality-for-cost]] [[project-aujust-sales-automation]]
