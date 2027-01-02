---
name: feedback-gha-billing-block-kills-private-cron
description: GitHub Actions の予算上限に達すると private リポの cron が全滅する（public は無料枠で生存）。分単位切り上げで短時間高頻度ジョブが割高
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-08-26T10:41:35.674Z
---

GitHub Actions の **Actions 予算（Budgets and alerts）に到達すると、`Stop usage when budget limit is reached` が発動して private リポの全ワークフローが起動しなくなる**。
public リポは無料枠なので動き続けるため、「一部のリポだけ動いている」という紛らわしい状態になる。

**見分け方（この文字列が出たらコードを疑わない）**:
`gh run view <id>` の ANNOTATIONS に
`The job was not started because recent account payments have failed or your spending limit needs to be increased`
が出る。**ジョブが起動していない**ので `--log-failed` はログを返さない（`BlobNotFound` / HTTP 404 になる）。失敗ステップも空になる。
→ ステップが失敗しているのか、そもそも起動していないのかで原因が全く違う。`.jobs[].steps` に failure が無いなら課金・権限側を見る。

**Why**: 2026-08-25 08:00 JST〜約29時間、`aujust-sales-automation` の全 cron（名刺同期15分・Gmail/ChatWork取込15分・Sheets同期毎時・Activity Digest毎時・夜間同期・ステップメール）と
`orgiast-weekly-bot` / `tanom-sns-poster` が停止していたのに誰も気付かなかった。PR の CI が落ちたのを追って初めて判明。
顧客からの問い合わせ取込が29時間止まっていた。[[project-cron-liveness-monitor]] の403とは**別の死に方**で、同じ「手で叩けば動く」罠でもない（手動も動かない）。

**復旧は支払い操作なので Claude では不可**（REST API に支払い方法・支出上限の変更エンドポイントは存在せず、`user/settings/billing/*` は 404。課金情報の読み取りにすら `user` スコープが必要で、既定トークンは `gist, read:org, repo, workflow` のみ）。
[Billing & plans](https://github.com/settings/billing) → `Budgets and alerts` で予算額を上げてもらう。**`Stop usage` のチェックは外させない**（硬い上限を残したまま枠だけ広げる）。

**費用の構造（実測 2026-08、aujust 1リポで月約5,700分・無料枠2,000分を引いて約$30）**:
GitHub は**ジョブごとに分単位で切り上げ**課金する。だから**短時間・高頻度のジョブが一番損**をする。

| ワークフロー | 月の実行回数 | 1回の実時間 | 切り上げ後 |
|---|---|---|---|
| cron-polling（15分毎） | 812 | 167秒 | 2,436分 |
| nightly-data-sync（日次） | 25 | 2,315秒 | 975分 |
| sheets-sync（毎時） | 427 | 71秒 | 854分 |
| manus-poll | 766 | **8秒** | **766分** |
| activity-digest | 449 | **9秒** | **449分** |

manus-poll と activity-digest は実計算3時間弱なのに1,215分（約$10）課金されている。
**対策 = 短時間・高頻度のワークフローを1本に統合して順次実行**（起動オーバーヘッドを1回に集約）。頻度を落とすのは業務要件次第。

**全ワークフローの実測（2026-08-26。10秒未満＝課金ブロックで未起動の run は除外して集計する）**:

| ワークフロー | 頻度 | 1回の課金分 | 月の課金分 |
|---|---|---|---|
| cron-polling | 15分毎 | 2.8〜3.2 | 約2,400 |
| **estimate-amount-sync** | 日次 | **42.8** | **約1,284** |
| nightly-data-sync | 日次 | 41.0 | 約1,230 |
| sheets-sync | 毎時 | 1.87 | 約799 |
| proni-sync | 日次 | 15.6 | 約468 |
| step-mail-send | 1日3回 | 1.0 | 約90 |
| subline-sync | 日次 | 2.5 | 約75 |

`estimate-amount-sync` と `nightly-data-sync`（どちらも実時間40分超の Node ジョブ）だけで**約2,500分/月＝約$20**を占める。
短時間高頻度の統合はここには効かないので、次の一手は**実行時間そのものを縮める／GHA から常駐PC・夜間バッチへ逃がす**。

**統合の実績（PR #73 + #74、2026-08-26 マージ）**: `manus-poll`(766分) を `cron-polling` へ、`activity-digest`(449分) を `sheets-sync` へ
ステップとして統合し **1,215分/月を廃止**。増分は cron-polling 側だけで実測100runsで +13分/100runs（約+195分/月）、
sheets-sync 側は 59-79秒 +9秒でも2分課金の枠内なので**増分ゼロ** → **正味 約1,020分/月（約$8）**。
旧ファイルは `workflow_dispatch` のみ残す（`schedule` を付け直さない）。

**統合先は「cron 式が完全一致するワークフロー」を選ぶ。頻度が違うものを分ゲートで混ぜてはいけない（PR #73 でやって #74 で撤回）**:
GitHub は schedule を**大量に間引く**ので、cron 式と実発火は一致しない（実測 2026-08-20）:

| ワークフロー | cron 式 | 実発火 |
|---|---|---|
| cron-polling | `*/15 * * * *` | **41回/日**・間隔ランダム（最大90分空く）・分は事実上ランダム |
| activity-digest | `0 * * * *` | 23回/日 |
| sheets-sync | `0 * * * *` | 22回/日 |

`*/15` の実発火分は `30,04,07,55,23,59,28,55,23,12,55,21,01,47,16,52,14,41,59,43,...` で、`:00-:14` に入るのは約23%しかない。
だから「15分毎のジョブ内で `MIN=$(date -u '+%-M'); [ "$MIN" -ge 15 ] && exit 0` して hourly を維持」は**成立しない**（23回/日→約10回/日に落ちる）。
`activity-digest` は「直近1時間」しか集計しないので、落ちた回のアクティビティは**二度と Discord に出ない＝データ欠損**。
→ 正解は同じ `0 * * * *` を持つ `sheets-sync` へ寄せること。**統合の可否は cron 式ではなく実発火時刻を実測して決める**
（`gh api "repos/O/R/actions/workflows/W.yml/runs?event=schedule&created=YYYY-MM-DD&per_page=100" --jq '.workflow_runs[].created_at'`）。
**統合すると前ステップの失敗で後続が silent skip される** → [[feedback_gha_step_silent_skip_on_prior_failure]]

**実行時間そのものを縮める側の実測（2026-08-26、PR #75）**:
短時間高頻度の統合が効かない長時間ジョブには、**per-row の往復を潰す**か**読み取り回数を減らす**しかない。

| 対象 | 現状 | 手当て | 結果 |
|---|---|---|---|
| `sync-estimate-amounts.ts` | 2,830秒 / 見積sheet 796本 | CONCURRENCY 5→12 | **2,280秒（-19%だけ）** |
| `sync-staff-from-sheet.ts` | 486秒 | 3,719件の per-row upsert → 500件チャンク配列 upsert | (要実測) |
| `import-from-customer-db.ts` | 423秒 | `sheet_row_id` プリロードで既取込行を問い合わせゼロで skip | (要実測) |

**並列度を上げても効かないことがある（重要）**: estimate 同期は CONCURRENCY を 2.4倍にしても -19% しか縮まなかった。
進捗ログが不均一（`12→132 sheets` は 35/min、`132→252` は 13/min）で、**上げた並列分が
DWD のレート制限のバックオフ待ちに変わっただけ**だった。律速は並列度ではなく**読み取り回数**。
796本のうち **501本（63%）が `unchanged`**＝読んでも変わらない。
→ 本筋は `predict-exhibitions.ts` と同じ `--stale N` 方式（鮮度管理）で読み取り自体を減らすこと。
**「並列度を上げる」は着手前に実効レート（総件数÷実時間）を出して上限との距離を確認してからやる。**

**遅いステップは処理量ではなく欠陥のことがある**: `cron-polling`（約2,400分/月・最大の残項目）の111秒のうち
68秒は名刺同期で、同じ27件を15分ごとに OCR し直していた（→ [[project-aujust-meishi-reocr-loop]]）。
**複数 run の出力を並べて同じ数字が続いていないかを先に見る**。

**How to apply**:
- private リポの cron が一斉に落ちたら、まず課金を疑う。個別のコード調査に入る前に ANNOTATIONS を読む。
- 新しく cron を作るとき「8秒の処理を15分毎」は課金上1分×回数になる。**既存ワークフローにステップとして足す**方が安い。
- `run_duration_ms` は `/actions/runs/{id}/timing` でしか取れない（一覧APIには無い）。`billable.UBUNTU.total_ms` は 0 を返すことがあるので `run_duration_ms` を使う。
- 予算に到達する前に気付くため、`Receive budget threshold alerts`（75/90/100%）は常にONにしておく。

## ⚠️ 上の実測表は古い run 由来だった（2026-08-27 訂正）

**ステップ時間は run によって桁が違う。1本の run から「この処理は○秒」と決めつけてはいけない。**
上表（cron-polling 167秒 / nightly 2,315秒 / staff 486秒 等）は古い run のサンプルで、
変更直前の schedule 実行を取り直すと**実態がまったく違った**:

| ステップ | 古い run（上表の根拠） | 直前 schedule(8/25-26) | 改修後(8/27 実測) |
|---|---|---|---|
| estimate-amount-sync 全体 | 2,830秒 | **2,973秒** | **1,837秒** (30.6分) |
| nightly 全体 | 2,315秒 | **1,547秒** | **1,367秒** (22.8分) |
| deal-info 取込 | 696秒 | **264秒** | **91秒** |
| 顧客DB取込 | 453秒 | **861秒** | 733秒 |
| スタッフ同期 | 526秒 | **7秒**（既に速かった） | 8秒 |

このため PR #75 の「スタッフ同期 526秒→10秒」という効果は**実在しなかった**（既に7秒）。
**必ず「変更直前の schedule 実行」を baseline にする**。`gh api ".../runs?event=schedule&per_page=3"` で
直近を取り、`/timing` と `--log` の `結果:` 行を両方見る。

**改修で実際に効いたもの（実測）**:
- `estimate`: 固定バッチ → ワーカープール + トークンバケット(55/分) で 49.6分 → 30.6分。
  **CONCURRENCY を 5→12 に上げるだけでは効果ゼロだった**（2,830→2,973秒。クォータ律速のため）
- `deal-info`: per-row SELECT/書込のバルク化で 264秒 → 91秒
- 残る大物は 顧客DB取込 733秒 と Score meetings 393〜550秒（後者は Claude API 課金も伴う）

**バルク化の落とし穴（実測）**: `ON CONFLICT` は同一statement内に同じ PK が2回あると
`cannot affect row a second time` で**チャンク全体を落とす**。溜めてから500件で投げる設計では
**キーで dedupe しないとフォールバックに全落ちして効果ゼロになる**（`links=1347` 全件フォールバックの実例）。
**トークンバケットは初期トークンを0にする**。満タン(=capacity)開始だと開始直後に一斉発射して 429 を踏む（43件中33件が最初の2分）。

## 索引の要約
- ジョブ未起動でログ空。分単位切り上げで短時間高頻度が割高
