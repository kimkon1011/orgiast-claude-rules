---
name: project-app-feedback-table-shared-across-apps
description: 営業アプリ(aujust-sales-automation)の app_feedback テーブルは複数アプリの不具合・要望フォームが共用。page_path が /admin/inquiries/* や /cases/* の件は営業リポジトリに該当コードが無く別アプリ宛。2026-10-08 iter59 で Codex が実測
metadata:
  node_type: memory
  type: project
  originSessionId: 8496580a-d246-4fc3-83c4-c9ad3a770600
  modified: 2026-10-08T09:18:56.120Z
---

# app_feedback は複数アプリ共用（2026-10-08 autopilot iter59 で判明）

`scripts/list-feedback.ts` が返す未対応件は投稿元アプリが混在している。振り分けは `page_path` で判断する。

| page_path | 宛先アプリ | 根拠 |
|---|---|---|
| `/dashboard`, `/customers/*`, `/deals/*` | 営業アプリ本体（aujust-sales-automation） | 既存 iter で修正・反映済み |
| `/admin/inquiries/*`（c94a5c57・eae6dd66・a8da874f・717c88b0） | 問い合わせ返信アプリ（リポジトリ未特定。投稿者は 川崎 登司子・森あさ美・佐藤優奈） | 営業 main に該当ルート無し、同 Supabase に inquiries / inquiry_replies テーブル無し（PGRST205） |
| `/cases/*`, `/help/【購買部】*`（f789fe33・a55430c9・e5d49cf9・d5d7d572） | 購買部アプリ | 内容が購買依頼・備品管理表・報酬転記 |

**Why:** iter59 で c94a5c57 を営業リポジトリで修正しようとして Codex が 2 回分（約 20 分）を空費し、調査メモだけの PR#139 を作ってクローズした。

**How to apply:**
- autopilot が営業未対応件を選ぶときは、まず page_path で宛先アプリを判定し、営業リポジトリ外の件は該当リポジトリを特定してから Codex に渡す。
- 問い合わせ返信アプリのリポジトリは `gh repo list kimkon1011 --limit 100` と `src/app/admin/inquiries` の有無、または app_feedback の投稿元列で特定する。特定できなければ kim に pause --question。
- 関連: [[project-autopilot-headless-cost-enforce-blocks-verify]]

## 追記 2026-10-08 iter60（監督が直接照会）
- 問い合わせ返信アプリの所在: GitHub kimkon1011 / seisaku-team-org の全リポジトリと gh search code に該当なし。Vercel の rebooth-site・212-virtual-office は `/admin/inquiries` が HTTP 404 で該当せず。Downloads 配下 depth6 の find も空。**残る候補は別 Vercel チーム / 別 GitHub アカウント所有**（kim へ1問だけ pause --question で確認する）。
- 営業アプリ側 報告者の Discord（orgiast ギルド、DM 宛先確定・未送信）: 川崎 登司子 = 1389052802445086721（toco.work）／ 森あさ美 = 1101062205337776138（表示 A_i、username ap_ii）／ 佐藤優奈 = 1423319951980232744（satou1319）。
- 制作アプリ（ブース制作アプリ）は origin 未登録のローカル git。本番反映は `gas-overlay-push.mjs --project . --files ... --deploy-webapp`（iter60 の scratch/iter60-evidence/iter60-final.json に deployCommand あり）。
