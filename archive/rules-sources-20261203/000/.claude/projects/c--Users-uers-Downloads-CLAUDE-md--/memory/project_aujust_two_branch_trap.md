---
name: project-aujust-two-branch-trap
description: aujust は本番デプロイが cost-opt-haiku、夜間 GitHub Actions が main と実行元が分かれており、片方だけ直すと無効
metadata:
  node_type: memory
  type: project
  originSessionId: 3cfb1dc7-aaa4-423c-b758-e6cac5a0b8e2
  modified: 2026-11-04T00:52:05.804Z
---

## 2026-11-04: 本番 = cost-opt-haiku 2d10d83（`dpl_2EzuRqMtzYNGuYSvVTB3pgYXZhrx`）
- cost-opt-haiku への push は Preview として自動ビルドされる。昇格は `vercel promote <preview の dpl_id> --scope kimkon-s-projects --yes`（本番 env で作り直しの新デプロイになる）。
- どの Preview がどの SHA かは `vercel inspect` では出ない。PowerShell で `vercel api "/v13/deployments/<dpl_id>"` の `meta.githubCommitSha/Ref` を見る（Git Bash だと `/v13/...` がパス変換されて Invalid arguments）。
- 昇格前に `git merge-base --is-ancestor <現本番SHA> <新SHA>` と `git diff origin/main origin/cost-opt-haiku` が空であることを確認した。

## ✅ 2026-11-03 更新: 2ブランチを統合して同一内容にした（最新の状態）

- 2026-11-02 時点で本番は cost-opt-haiku 系（5b56342）から CLI で出ており、main の PR #178 以降（`/api/external/event-rental-order` など）が本番に無かった（nishi-PC の依頼が期限切れのまま放置された）。
- 監督（kim-PC）が **この memory を読まずに** main（ff29438）だけを本番へ出し、cost-opt-haiku 限定の #191 申込確定の自動検知（`/api/cron/order-confirm` が 404 に）・#145・#192〜#194 を本番から消す退行を起こした。
- 直し方: cost-opt-haiku に main をマージした統合版（21541bf、`dpl_7LzKfuAGo7vmR5CkjVA7vsLzheTF`）を本番へ出し、PR #196（→main、b414961）と #197（→cost-opt-haiku、ff5c6d2）を**マージコミット方式**で入れた。`git diff origin/main origin/cost-opt-haiku` は差分ゼロ。
- 統合版は CI の build が GitHub ランナーの既定ヒープ約2GBを超えるため、ci.yml の Build に `NODE_OPTIONS=--max-old-space-size=6144` を追加した。
- `vercel.json` の `git.deploymentEnabled.main: false` は残っている（main マージでは本番に出ない）。本番デプロイ前に必ず「本番の SHA」と両ブランチを `git log origin/main..<本番SHA>` / 逆向きで突き合わせ、**片方だけを出さない**。
- 本番の健全性確認: `POST /api/external/event-rental-order` と `/api/external/seisaku-mail`（body `{}`）が 401、`GET /api/cron/order-confirm` が 401（どれかが 404 なら片側のブランチが欠けている）。

## ⚠ 2026-10-15 更新: 本番は main 系からの CLI デプロイに移った（下の表は旧状態）

2026-10-15 00:42 JST の本番デプロイは main 系 `a3d5404`（#150）から `vercel --prod` で出ていた（別セッションの wt-deploy 作業ツリー）。
決め手は**本番の vercelConfig と各ブランチの vercel.json の突き合わせ**: 本番にある `proni-auto-lose` cron は main 系にしかなく cost-opt-haiku（origin/ローカルとも）に無い。
Vercel の CLI デプロイは git コミット情報を持たない（`vercel inspect --format json` に gitSource 無し）ので、**どのブランチが本番かは毎回この突き合わせで判定**する。
docs/HANDOVER-cr-2026-10-09.md の「本番は cost-opt-haiku」は古い。cost-opt-haiku はローカル13先行/origin46先行で分岐したまま放置。

aujust-sales-automation は**実行元が2系統に割れている**（いた）。片方だけ直すと「マージしたのに何も変わらない」になる。

| 何が動くか | 実行元ブランチ | 反映方法 |
|---|---|---|
| Web アプリ / API / cron route（`/api/cron/*`） | **cost-opt-haiku** | `vercel --prod`（CLI 手動。main は本番に出ない） |
| 夜間データ同期（`.github/workflows/nightly-data-sync.yml` 02:30 JST） | **main** | schedule 実行は常にデフォルトブランチ = main のコードを使う |

2026-09-05 実測: 両ブランチは **cost 側だけ167コミット / main 側だけ201コミット**と大きく乖離し、
`scripts/sync-staff-from-sheet.ts` は **main の方が新しい**（main 2026-08-26 `94a3fe3` / cost 2026-06-11 `9a7d40c`）。
cost-opt-haiku を土台に scripts/ を直して PR を出すと、**古い版への変更**になり、しかも夜間ジョブには一切効かない
（PR #95 でこれをやってしまい draft に戻した）。

**判断のしかた**: 触るファイルが `scripts/` か `.github/workflows/` なら base は **main**。
`src/` のアプリ本体・API route なら base は **cost-opt-haiku**。着手前に
`git log -1 --format="%ad %h" --date=short origin/main -- <path>` と cost 側を**必ず突き合わせる**。

関連: [[feedback_aujust_vercel_main_clobbers_prod]] [[project_aujust_dunning]]

## 実害3件目・最大のもの（2026-09-13）: ワークフロー自体が main に無く、督促が11日間動いていなかった

`.github/workflows/dunning-push.yml` が **cost-opt-haiku にしか無く main に存在しなかった**。
schedule は常にデフォルトブランチで起動するので、**2026-09-02 の督促機能投入以来一度も発火していなかった**。
アプリ側は正常にデプロイされ `dryRun=1` で正しく応答するため、**コードを何度見ても気付けない**。

**気付いた決め手は「投稿先の実物」と「記録テーブル」を見たこと**:
- `dunning_notifications` に 2026-09-01 以降のレコードが **0件**（実行されていれば必ず入る）
- Discord の当該チャンネルを `list_messages` で実読みし、督促投稿が1件も無いことを確認
  （紛らわしいことに別系統の「未入金アラート」bot の投稿はあった。bot 投稿がある＝自分のが動いた、と誤認しない）

**教訓**: 「マージした」「デプロイした」「CI 緑」「エンドポイントは dryRun で正常」は
**定期実行が動いた証拠にならない**。定時ジョブを作ったら必ず
①`gh workflow list` に出るか ②実行の副作用（記録テーブル/実際の投稿先）に痕跡が残るか、の2点で確かめる。
特に **base を間違えたワークフローは「存在しない」ので、失敗ログすら残らず完全に無音**になる。

修正: PR #107 で main に同内容を追加 → `gh workflow list` で `Dunning Push active` を確認。
