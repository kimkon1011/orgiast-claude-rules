---
name: project-cloud-ledger-sheet
description: クラウド契約・プロジェクト所在・PCログインを1枚のスプレッドシート3タブで管理する台帳。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 9d18f95d-0d3b-4d13-b27f-9013911dcbf2
  modified: 2026-08-28T12:08:00.968Z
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
