---
name: project-cloud-ledger-sheet
description: クラウド契約・プロジェクト所在・PCログインを1枚のスプレッドシート3タブで管理する台帳。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 9d18f95d-0d3b-4d13-b27f-9013911dcbf2
  modified: 2026-09-07T17:26:20.034Z
---

kim 指示（2026-08-28）「各パソコンの GitHub や Vercel やそれ以外のクラウドの契約しているものを
一つのスプレッドシートで管理したい。プロジェクトの情報やアカウントで迷子になることが多発している」。
kim の選択: **3タブ全部作る** / **支払い元カードも記載**（下4桁のみ）。
PR #119 / #120 / #121 / #122 / #123 マージ済み。仕様は `docs/cloud-ledger-spec.md`。

## 台帳
`オージャスト クラウド契約・プロジェクト台帳`
`https://docs.google.com/a/orgiast.jp/spreadsheets/d/1soai_gMbH0C-67J8680Y26Y7KJWkV87sFZxCgDQ2BbI/edit`
Drive `作業ファイル_機密`（`1-YirplGpBAEIqMW-mtjJaPWFaI6qdRb2`）配下。
**共有は domain=orgiast.jp の writer のみ**（`anyone` なし・実測で確認）。
既存の「オージャストAI設定」「備品管理表関係データ保管用」は `anyone`＝編集者のままなので
**カード列を持つこの台帳は絶対に相乗りさせない**。

| タブ | 1行の単位 | 誰が書くか |
|---|---|---|
| `プロジェクト所在地図` | 1プロジェクト | `tools/project-locator.mjs`（kim機で実行） |
| `クラウド契約` | 1契約 | 人／Claude。**機械はカード・支払い元名義を書けない**（許可リストに入れていない） |
| `PCログイン` | PC×サービス | 全PCが夜間に自己申告（`fleet-sheet-report.mjs --cloud`） |

GAS は既存の `gas/fleet-status-sheet/`（`CloudLedger.gs` / `CloudLedgerLogic.gs`）。
Script Property `CLOUD_LEDGER_SHEET_ID` / `CLOUD_LEDGER_FOLDER_ID`。
コマンドキューに `setupCloudLedger` / `describeCloudLedger` / `setCloudLedgerFolder` を登録済み。
**`setupCloudLedger` は冪等かつ修復的**（不足タブを補い、ヘッダの無い空タブを直し、空の既定シートを消す）。

## 「迷子」の実体（初回実測 2026-08-28）
GitHub 16リポ（org 所属なし・`kimkon1011` 個人のみ）に対し Vercel は15プロジェクト。
**GitHub リポと結び付かない本番が8件**あった:
`exhibition-japan`→expo-index.com / `gakkai-sponsor`→sponsor.gakkaisupport.jp /
`discord-mcp-connector` / `212-virtual-office` / `rebooth-site` / `tetsuko` /
`claude-watch-inbox` / `event-shop-rental`。
名前がズレているものもある（`tetsuko-unified`↔`tetsuko`、`gakkai-sponsor-cron`↔`gakkai-sponsor`）。
**推測マッチはしない**（他プロジェクトを混ぜるくらいなら空）。突合できないものは独立行で必ず載せる。

## 触る前に知っておくこと
- **Vercel CLI は一覧を stderr に書く**。stdout だけ読むと exit 0 のまま0件になる
  → [[feedback_cli_writes_table_to_stderr]]
- **Windows の `vercel` は .cmd シム**で `spawnSync` から直接起動できない。
  実行は `cloud-inventory.mjs` の `runCloudCommand` に集約してある。各所で書き直さない。
- **機械の列は常に最新で上書きする**（空値のときだけセルに触らない）。
  「空欄のときだけ埋める」にすると `最終コミット` `更新日時` が初回で凍る。人の列は許可リストで守る。
- `開発PC` は `resolveReporterLabel` の値（`kim-PC`）を使う。`os.hostname()` を直に書くと
  PCログインタブと別名になって突合できない＝迷子を作る側になる。
- `describeCloudLedger` は**カード列の値を返さない**。シート本文は PC 側にも Claude 側にも読ませない。
- クライアントのタイムアウトは60秒。**タイムアウト＝未達ではない**（サーバ側は完了していることがある）
  ので再送しない。

## 現状（2026-08-28 実測）
プロジェクト所在地図 24行 / クラウド契約 24行 / PCログイン 7行（kim-PC のみ。他PCは夜間で入る）。
`Google Cloud` が2行ある（自動検出のSAアドレスと、手で入れた `aujust-sales-automation`）。統合は要判断。
**プラン・月額・カード下4桁は未入力**。ここは人が埋める前提で列だけ用意してある。

関連: [[project_fleet_status_sheet_sync]] [[project_pc_inventory_sheet]]
[[feedback_never_emit_credentials_from_memory]] [[feedback_delegation_paths_fail_silently]]

## 2026-08-30 追加分（gemini-cli 復旧セッションで判明・**台帳未登録**）
kim 指示「どのPCでどのプロジェクトでどのアカウントでどのAPI/クラウドかを整理したい。今回のものも追加して」。
**書き込みクライアントが存在しない**ことに注意: GAS 側は `kind:'cloud-contract'` の受け口を実装済みだが、
`tools/` に**それを送るツールが1本も無い**（`git grep cloud-contract origin/main -- tools` が0件）。
`cloud-login` は `fleet-sheet-report.mjs --cloud` が送るが、契約行は人が手で入れる前提のまま。
→ **整理セッションの最初の1件は「契約行を送るクライアントを作る」**。無いと「迷子」を機械が書けない。

### `クラウド契約` タブに足すべき行
| サービス | アカウント | プラン | 管理画面URL | 備考 |
|---|---|---|---|---|
| Google AI Studio (Gemini API) | **不明（要特定）** | 無料枠 | https://aistudio.google.com/apikey | 下記の「迷子」本体 |
| Google AI Studio (Gemini API) | 画面表示のアカウント | 無料枠（`前払いを設定` 未実施） | 同上 | プロジェクト `TrackPlanner`(`trackplanner`) / キー末尾 `...C-Hs` / 作成 2026/05/13 |

### 迷子の実例（この台帳が解こうとしている問題そのもの）
- **MCP `gemini-cli` が実際に使っているキー（末尾 `...faeQ`）が、AI Studio のキー一覧に出てこない**。
  フィルタは「すべてのプロジェクト」で1件（`...C-Hs` / TrackPlanner）のみ。
  → 使用中のキーは**別の Google アカウント、または AI Studio に未インポートのプロジェクト**に属する。
  **キー文字列からも API 応答（200/429 のどちらも）からも所属プロジェクトを逆引きできない**ので、
  機械では特定できない。人が発行元画面で確認するしかない＝**台帳が無いと二度と辿れない典型例**。
- 実害: 「課金を有効化する」と決めても、**どのプロジェクトに課金すればいいか分からない**状態で止まる。

### `PCログイン` タブ（このPC = kim-PC）の実測
- **Google Cloud: サービスアカウント `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com` のみ**。
  `gcloud auth list` にユーザー資格情報が1件も無く、ADC（`application_default_credentials.json`）も不在。
  既定プロジェクトは未設定で、請求 API は project `95171879606` で無効。
  → **このPCからは GCP の課金操作・プロジェクト作成が一切できない**。台帳の `状態` は
  `ログイン済み` ではなく **SA のみ**と書き分けないと、後で「このPCでできるはず」と誤解する。

### 秘密の所在（台帳に「どこに置いてあるか」を書くべきもの）
- `GEMINI_API_KEY` は **`~/.gemini/.env`** と **`~/.claude.json` の MCP 登録 `env`** の2箇所に平文で存在し、
  `claude mcp get gemini-cli` で**画面に出る**。値は台帳に書かない（[[feedback_never_emit_credentials_from_memory]]）が、
  **「どこに置いてあるか」は台帳に書く**。でないとローテーション時に取りこぼす
  （[[feedback_secret_rotation_needs_client_refresh]] の全社締め出しと同型）。

### 【解決 2026-08-30】使用中キーの所属が確定（kim が画面で特定）
機械では逆引きできなかったが、**kim が AI Studio のアカウントを切り替えて特定**した。確定値:

| サービス | アカウント | プロジェクト | キー | 作成日 | 請求階層 |
|---|---|---|---|---|---|
| Google AI Studio (Gemini API) | **kim@orgiast.jp** | **Default Gemini Project** (`gen-lang-client-0713505547`) | `...faeQ`（**MCP `gemini-cli` が使用中**） | 2026/08/04 | 無料枠 |
| Google AI Studio (Gemini API) | kim@orgiast.jp | Default Gemini Project (`gen-lang-client-0713505547`) | `...HzJQ`（Default Gemini API Key・用途不明） | 2026/08/04 | 無料枠 |
| Google AI Studio (Gemini API) | 別プロファイルのアカウント | TrackPlanner (`trackplanner`) | `...C-Hs` | 2026/05/13 | 無料枠 |

- **教訓（台帳の存在理由そのもの）**: 同じ AI Studio でも**ブラウザプロファイルが違うと別アカウントの一覧が出る**。
  最初のスクショ（TrackPlanner のみ1件）は別プロファイルで、**「すべてのプロジェクト」フィルタでも
  他アカウントのキーは出ない**。「一覧に無い＝存在しない」と読むと誤診する。
- **要判断（§1.12 との不一致）**: このキーは **kim@orgiast.jp** に載っている。
  §1.12 の既定は共有＝`seisaku-team@orgiast.jp` で、kim@ は Workspace Admin 操作のみのはず。
  全PCの MCP が kim 個人のアカウントのキーに依存している状態なので、
  **seisaku-team へ移すか、kim@ のままにするかを台帳整理時に決める**。移すなら鍵の再配布が伴う
  （[[feedback_secret_rotation_needs_client_refresh]] の順序を守ること）。
- `...HzJQ` は**用途不明の野良キー**。使っていないなら削除候補（台帳に載せてから消す）。

## 【解決 2026-09-08】cloud-contract 送信クライアントは既に実装済み（PR #167・当memoryの記述は陳腐化）
`tools/cloud-contract-fill.mjs` が `kind:'cloud-contract'` を GAS `upsertCloudContracts` へ送るクライアント本体。
freee カード明細集計JSON(`--input`)→ベンダー名を `VENDOR_TO_SERVICE` 辞書で台帳の実キー(`cloud-describe`で取得)に解決→
直近課金から月額・請求サイクルを判定して送信。dry-run/ambiguous/missing/stale の分類ログ付き。
`node --test tools/cloud-contract-fill.test.mjs` 9/9 pass（2026-09-08 auto-session 実測）。
**「送信クライアントが無い」は 2026-08-30 時点の話で、以後に解決済み。次にこの行を next-session.md で見たら削除してよい。**

## 索引の要約
- GitHubと結び付かないVercel本番が8件。**カード列を持つのでanyone共有の既存シートに相乗りさせない**
- cloud-contract送信クライアントは実装済み（PR #167）。「無い」は古い記述

### 【確定 2026-08-30】Gemini API を有料化（台帳に転記する値）
| 項目 | 値 |
|---|---|
| サービス | Google AI Studio (Gemini API) |
| アカウント(ログインID) | **kim@orgiast.jp** |
| プロジェクト | Default Gemini Project (`gen-lang-client-0713505547`) |
| プラン | **有料（Cloud Prepay / 前払い）** ※無料枠から変更 |
| 課金アカウント | `Cloud Prepay 01912F-28468D-1F846D` |
| 支払い元カード(下4桁) | Mastercard **1109**（※人が書く列） |
| 初回チャージ | ¥5,000 / **オートチャージ ON**（残高 ¥2,000 未満で ¥5,000 追加） |
| **月間上限** | **¥20,000** ← 暴走時の損失上限はここで頭打ち |
| 用途 | MCP `gemini-cli`（長文脈の委譲・Google 検索グラウンディング） |
| 管理画面URL | https://aistudio.google.com/apikey |

- 無料枠の内訳（有料化後も適用される無料分）: **検索グラウンディングは月 5,000 検索クエリまで無料**、
  超過分が **$14 / 1,000 クエリ**。1プロンプトが内部で複数検索を出すと**その数だけ計上**される。
  通常トークンは Flash で 入力 $0.75 / 出力 $3.75（100万tok・2026/12/31 まで）。
- **オートチャージ ON なので、暴走した場合は月 ¥20,000 まで自動で払う**。
  この上限が唯一の防波堤なので、**上限を上げるときは必ず利用量の監視とセットにする**。

## 【解決 2026-08-31】DWD クライアント `110910358431552197763`(表示名 drivecopy・スコープ11件) の用途を特定

台帳の「APIクライアント(DWD)」タブで「用途不明・最も権限が広い」として棚卸し対象になっていたクライアントの正体を確定した。**削除しないこと**（現役の自動化が依存している）。

- **実体**: SA `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com`（project `aujust-sales-automation`）。
  `メール処理アプリ/.gcp/sheets-sa.json` の `client_id` フィールドが完全一致して特定（[[feedback_dwd_client_id_reverse_lookup]]）。
- **管理コンソール上の表示名が `drivecopy` なのは GCP IAM の display name が古いまま**（SA 作成時の名残と推定）で、
  実際の用途とは無関係。email/client_id が正、display name は当てにならない。
- **使っている機能（すべて aujust-sales-automation リポ・現役）**:
  - `src/lib/gmail-dwd.ts` — DWD で `seisaku-team@orgiast.jp` を impersonate。コメントに Client ID `110910358431552197763` と
    scope(`gmail.readonly`,`gmail.compose`,`gmail.send`)が明記されている（設計時の自己文書化）
  - `src/app/api/cron/gmail-poll/route.ts` — Vercel Cron 4本の1つ。seisaku-team 共有 Gmail の受信ポーリング（統合インボックス取り込み）
  - `src/lib/gmail-draft.ts` — 資料送付メール機能（案件詳細→テンプレ選択→添付付き下書き）が `seisaku-team@orgiast.jp` の下書きを作成
- **11スコープ全部が1機能ではない**: 同じ SA(`GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON` を使い回す設計)が
  Sheets/Drive 系（`meishi-sync.ts`, `event-master-sheet.ts`, `sync-estimate-amounts.ts` 等)や
  他リポ（`メール処理アプリ`の購入ログ、impersonate は `kim@orgiast.jp`）からも共有されているため、
  gmail 3scope 以外の残り8scopeはこれら周辺機能の蓄積と推定（drive/spreadsheets/calendar 系）。
  **1つの SA を複数プロジェクトで使い回す設計自体がスコープ肥大の原因** — 新規プロジェクトでは専用 SA を切る方が
  棚卸し性は上がるが、今回は「動いているものを壊さない」を優先し現状維持と判断。
- **台帳の該当行（人が更新する運用のタブなので機械側からは書き込まず、次に開いた人が転記する値）**:
  用途=`aujust-sales-automation の Gmail 統合インボックス(受信ポーリング)+資料送付メール下書き機能` /
  関連プロジェクト=`aujust-sales-automation` / 確度=`確定` / 登録の要否=`必要(現役・削除禁止)` / 最終確認日=`2026-08-31`

## 2026-08-30 統合完了 — 台帳が唯一のURLになった（PR #153 マージ済み）
kim 指示「稼働状況シートの内容を台帳に全部統合。**このURLさえあれば迷子にならない**ようにしたい」。

旧「オージャストAI設定 実施状況＆整合性チェック」(`14B_vaAr-…`) の
**稼働状況タブ（実名は `Untitled` だった）→ 台帳の `PC稼働状況`** と **`拡張機能監査`** を台帳ブックへ複製し、
Script Property `SHEET_ID` を台帳IDへ切替・`SHEET_TAB_NAME` を削除した。**書き込みロジックは1文字も変えていない。**
台帳のタブは `目次` / `プロジェクト所在地図` / `クラウド契約` / `PCログイン` / `PC稼働状況` / `拡張機能監査` の6枚。
先頭の `目次` に「各タブの1行の単位 / 何が分かるか / 誰が書くか / 更新タイミング」と外部シート（PC管理表）リンクを機械が書く。

**要点: 書き込み先が Script Property 1つ（`SHEET_ID`）に集約されていたので、タブを引っ越して property を差し替えるだけで
夜間報告・毎朝09:23の稼働判定・拡張機能監査の全経路が台帳へ移った。** 行マッチングや許可リストには触れていない。

- `unifyIntoCloudLedger`（`gas/fleet-status-sheet/LedgerUnify.gs`・コマンドキュー登録済み・`{"dryRun":true}` 可）は**冪等**。
  2回目は `alreadyUnified:true` で何もしない。冪等判定は**移行先での名前**で行う（改名して移すため、元名で見ると二重に作る）。
- `setupOnce()` が `SHEET_ID` を**無条件で旧IDへ戻していた**のを修正済み（未設定時のみ設定）。
  これを直さないと、誰かが setupOnce を押した瞬間に全PCの夜間報告が旧シートへ逆流する。
- 旧シートは**消していない**。タブを `【移行済】…` に改名し、先頭に `▶この表は移行しました` タブ（新URL入り）を置いた。
- **共有範囲が変わる**: 旧シートは `anyone`＝編集可、台帳は **orgiast.jp ドメイン限定**。
  個人 Gmail しか持たない相手は台帳を開けない（カード下4桁列があるので緩めない方針）。

実測の検証: `describeFleetConfig` → `sheetId`=台帳 / `sheetTabName`=`PC稼働状況`（ヘッダ探索で再解決）、
`describeFleetLiveness` → 25行すべて移行先で読める、`目次`/旧シート案内タブは CSV エクスポートで実物を確認。
関連: [[feedback_sheet_csv_export_returns_first_tab_only]]
