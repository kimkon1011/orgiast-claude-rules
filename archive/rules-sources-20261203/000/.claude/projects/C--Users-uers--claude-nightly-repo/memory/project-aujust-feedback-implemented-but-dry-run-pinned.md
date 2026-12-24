---
name: project-aujust-feedback-implemented-but-dry-run-pinned
description: "営業アプリ(aujust-sales-automation)の未対応 feedback は「実装済みだが安全ゲートで未適用」のものが多い。b82969df(アイミツ自動失注) は PR#138 で実装・main マージ済みだが vercel.json の cron が ?dryRun=1 固定で本番未適用。2026-10-09 実測"
metadata:
  node_type: memory
  type: project
  originSessionId: 6ad8e35c-b937-4950-91ca-c82b8fc62fdc
  modified: 2026-10-08T18:16:40.898Z
---

# 営業アプリ feedback は「実装済み・未適用」があり得る（re-implement 防止）

2026-10-09 の停滞セッション再開で実測。

- **b82969df**（アイミツで1年以上返信なし → 失注化 + 次回連絡日クリア、起票 2026-09-16 百瀬）:
  - 実装済み。`src/lib/proni-auto-lose.ts` + `src/app/api/cron/proni-auto-lose/route.ts` + `test/proni-auto-lose.test.ts` が origin/main に存在（commit b1effb9 / PR #138）。
  - origin/main の `vercel.json` に cron `/api/cron/proni-auto-lose?dryRun=1`（`0 20 * * *`）登録済み。
  - **だが `?dryRun=1` 固定のため実処理は 0 件**。`isAutoLoseDryRun()` は `execute=1` かつ `dryRun!=1` の時だけ live。→ 要望は本番未適用のまま feedback は status=new。
  - dry-run 実測（`node node_modules/tsx/dist/cli.mjs scripts/expire-stale-proni.ts`、読み取りのみ）: scanned 897 / candidates **1 件のみ** = deal `b5222550`「【熊本・1月実施】地熱発電所お披露目会」lastInbound=2022-11-11 / status 長期フォロー。
  - 適用に切り替えるには vercel.json を `?execute=1` にして本番デプロイ。安全ゲート解除なので kim の承認が要る（独断で外さない）。

**Why:** 「未対応件」であっても既にコード・cron まで用意済みのものがある。feedback タイトルだけ見て再実装すると二重実装になる。objective の完了条件（未対応 0 件・反映済み）は「実装」ではなく「本番適用 + done 化」で判定する。

**How to apply:**
- 営業アプリの未対応を Codex に渡す前に、まず `git -C <repo> log --oneline origin/main | grep <feedback-id>` と対象 cron/route の有無、`vercel.json` の dry-run/execute を確認する。
- vercel.json は `deploymentEnabled.main=false`。main マージだけではデプロイされないので「本番反映済み」の判定は必ず本番 read-back で行う。
- 関連: [[project-booth-feedback-ledger-stale]] / [[project-app-feedback-table-shared-across-apps]]
