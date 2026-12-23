---
name: feedback_gha_step_silent_skip_on_prior_failure
description: GHA は前のステップが失敗すると後続ステップを silent skip する。コスト削減で cron を1ジョブに統合する時は全ステップに if:!cancelled() を付ける
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 03a28c2f-4dd9-40ed-8f93-d77587046406
  modified: 2026-08-26T09:47:51.891Z
---

GitHub Actions は**あるステップが失敗した時点で、同じジョブの後続ステップを `skipped` にする**。
独立ワークフローだった処理を「課金分を削るため」1ジョブのステップとして統合すると、**それまで無かった失敗の連鎖が生まれる**。
→ 統合するなら**全ステップに `if: ${{ !cancelled() }}`** を付ける。これで前段が失敗しても後続は必ず走り、ジョブ全体は赤いまま（失敗は隠れない）。
`continue-on-error: true` は失敗自体を成功扱いにして見えなくするので使わない。

**Why**: 2026-08-26、`aujust-sales-automation` の `cron-polling.yml`（curl を 4 本並べたジョブ）で
`HP inquiry sync` の失敗により **`名刺 form sync (増分)` が silent skip** されていた（2026-08-21 / 08-24 の schedule run で実測、直近 60 runs 中 1 回）。
curl は `-f` を付けていないので HTTP 500 では失敗せず、**タイムアウト（exit 28）だけがステップを落とす**。
つまり「重い endpoint がタイムアウトすると、その後ろの取り込みが全部止まる」構造だった。
`名刺` は nightly でも同期するので翌朝には追いつくが、**気付ける表示が一切出ない**のが問題。PR #73 で修正。

**How to apply**:
- 独立した副作用を持つ処理をステップとして並べたら、2 番目以降に `if: ${{ !cancelled() }}`。
- `curl` を監視に使うなら、HTTP コードを落としたいのか（`-f`）タイムアウトだけ見たいのかを意識する。
  `-o file -w "HTTP %{http_code}"` だけでは 4xx/5xx は緑になる。
- ステップの skip は run の一覧からは見えない。`gh api repos/O/R/actions/runs/{id}/jobs --jq '.jobs[].steps[] | "\(.conclusion)\t\(.name)"'` で確認する。
  `.jobs[].steps` が**空**なら「ステップが失敗した」のではなく**ジョブが起動していない**（課金ブロック等）→ [[feedback_gha_billing_block_kills_private_cron]]
- **`run_duration_ms` には課金ブロックで起動しなかった run の 2〜4 秒も混ざる**。コスト試算するときは 10 秒未満を除外しないと平均が実態より軽く出る。

関連: [[feedback_gha_billing_block_kills_private_cron]] [[project_cron_liveness_monitor]] [[project_aujust_sales_automation]]

## 索引の要約
- cronを1ジョブに統合するなら全ステップに `if: !cancelled()`
