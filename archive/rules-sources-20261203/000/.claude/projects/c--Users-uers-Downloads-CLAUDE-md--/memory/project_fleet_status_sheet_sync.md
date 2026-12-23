---
name: project-fleet-status-sheet-sync
description: フリート日次点検の結果をシートへ自動反映する仕組み。書き込み先は2026-08-30に「クラウド契約・プロジェクト台帳」の PC稼働状況 タブへ移行済み。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: c1ff9619-63c2-4394-a479-cd1e981ff642
  modified: 2026-08-30T10:41:27.983Z
---

# フリート点検 → AI設定シート 自動反映（2026-08-19 実装、PR #23）

対象シート: 「オージャストAI設定 実施状況＆整合性チェック」
`https://docs.google.com/a/orgiast.jp/spreadsheets/d/14B_vaAr-WrHMsVTpR4hzN62__JhfbylJvcfEhtfukn4/edit`

## 構成
- `gas/fleet-status-sheet/` … **standalone** GAS の Web App(`doPost`)が受け口。
  各PCに認証情報を配らない設計（書き込み権は GAS＝kim 認可側に閉じる）。
  バインドにしないのは、既存シートにスコープを追加すると simple `onOpen` が止まる実害があるため
  （[[feedback_gas_scope_addition_suppresses_onopen]]）。Drive コマンドキューも同梱。
  scriptId: `1BbN5RkaSUhjQdDx8egfwMxg79tkt8j1UdepNIO45rEF6RGYy83f8T8xI`
  Web App デプロイID: `AKfycbwyZXLJsVngZQy17i8ZqsQUCRx66AIs9p3wQbW55vMq6GObJes5R5WyJrSBhyknN3ibPg`（更新時は
  `clasp deploy --deploymentId <このID>` で URL を維持する）
- `tools/fleet-sheet-report.mjs` … 送信側。**値は再計算せず既存 state を読むだけ**
  （`cost-loop-state.json` / `cost-enforce.json` / `.tool-adoption-state.json` /
  `.cost-reporter-state.json` / `executor-usage.jsonl`）。日次は fleet-poller に便乗。
- `fleet-pc-map.json` … ラベル→D列(自己申告PC名)の対応表。**まだほぼ空**。
- URL とトークンは `~/.claude/fleet-sheet.env`（新規ファイルであることが重要 → [[project_orgiast_keyserve]]）。

## 触る前に知っておくこと（実データ由来の落とし穴）
- **D列(自己申告PC名)は一意でない**。「金功勇PC」の行が2行あり F列は kim-PC と kimko-PC で別PC。
  だから突合の**第1キーは F列(機械生成のラベル)**。「D列一致だが F列に別ラベルが入っている行」は
  他PCの行を奪うので絶対に触らない。
- **O列(整合性)には kim の手書きが入る**（`kim本人・要委譲徹底` 等）。機械的な値で上書きしない。
  新規追記時だけ「未マッピング」を立てる。
- **A〜E は人間の手入力。読むだけ**（追記行でも書かない）。
- **タブ名は不明のまま運用している**。ファイル名をタブ名として渡すと `getSheetByName` が null で落ちる。
  1行目に必須ヘッダが揃うタブを探して Script Property `SHEET_TAB_NAME` にキャッシュする方式。
  照合は NFKC 正規化＋空白除去（全角/半角括弧の差で「見つからない」と誤判定しないため）。
- 列レターはハードコードせず**ヘッダ文字列で解決**する。
- Fable5 は**データが無いとき「未検出」と断定しない**（「判定不能」にする）。
  判定できないのに合格扱いにするのは [[feedback_delegation_paths_fail_silently]] と同じ誤り。

## 稼働状態（2026-08-20 実配線まで完了）
- PR #23 マージ済み。表示修正は PR #32（JST 表記・委譲率のパーセント化）。
- kim が `setupOnce` 実行済み → Web App 認可完了。コマンドキューも稼働（`setFleetToken` 実行を result で確認）。
- 実シートへの書き込みを read-back 検証済み: **A〜E列と既存行のO列(kim の手書き)は無傷**、**連投しても行が増えない**。
- `fleet-sheet.env` は keyserve から全PCへ配布中（配布ファイル 9本→10本、既存9本は無傷）。

## なぜメンバー5台が一度も反映されなかったか（2026-08-21 真因特定・修正済 bae5a82 / 7573c66）

シート実データで確認: 機械が書いた行は `kim-PC` の1行だけ。2〜5行目の 8/16 データは旧・手入力。**3段の失敗が重なっていた**。
1. `tools/fleet-sheet-report.mjs` がリポに入ったのは **2026-08-20**。5人のインストールは **8/17-8/18** ＝ ツール自体が未配布。
2. **`~/.claude/hooks/` の凍結コピー問題**（この件の本丸）。SessionStart が実行するのは install 時にコピーされた `onboarding-sync.ps1` で、**自分自身を更新しない**。リポ自己更新が .ps1 に入ったのは 8/19 なので、それ以前に入れたPCには**永久に届かない**。kim 機の実物は **7月22日版**だった。
3. 鍵配布 `provisionKeys()`(keyserve) は `onboarding-sync.mjs` にしか無いのに、`register-hooks.mjs` の `add()` が拡張子を落として重複判定するため、`.ps1` 登録済みの Windows では `.mjs` が**永久に追加されない**。→ `fleet-sheet.env` が配られず、`fleet-sheet-report.mjs` は URL/TOKEN 未設定で**無言 return**（発見不能）。

**修正**:
- `register-hooks.mjs`: `migrate()` で SessionStart の `onboarding-sync.ps1` → リポの `onboarding-sync.mjs` へ置換（1本に集約）。**凍結コピー問題を構造的に終わらせる**（.mjs は自分が動いているリポ自体を更新する）。
- `hook-selfcheck.mjs`: `REQUIRED_HOOKS` に `['SessionStart','onboarding-sync.mjs']` を追加。**これが無いと移行が誰にも発火しない**（旧機の凍結 .ps1 は register-hooks を呼ばず、selfcheck は「欠落」時しか動かないため）。.ps1 のコマンド文字列は `onboarding-sync.mjs` を含まないので includes 判定で欠落になる、という仕掛け。
- `install-orgiast.ps1`: 初回取込を `onboarding-sync.mjs --force` に（再実行だけで鍵一式が届く）。node 無い時だけ .ps1 フォールバック。
- ONBOARDING §3.0.5: 凍結PCの自己修復導線。**既存PCに唯一届く経路は各自の CLAUDE.md**（凍結フックでも CLAUDE.md 同期だけは動く）。
- `fleet-sheet-report.mjs`: 未設定時に stderr へ1行（exit 0 維持）。selftest/verify-setup に `fleet-sheet.env` チェックを追加。

**到達経路（重要）**: kim 機と `hook-selfcheck` 登録済みPCは**次回セッションで自動移行**。`hook-selfcheck` より前に入れたPC（＝この5台）は自動では治らないので、**Windows 配布Docの同じ1行を貼り直してもらう**のが確実（新コマンド不要）。

## 続報（2026-08-25 実機で確認・PR #41/#42/#44 で修正）

メンバーPC1台の実状態: `~/orgiast-claude-rules` は **git リポジトリですらない古い配布コピー**で
`tools/` に `register-hooks.mjs` も `onboarding-sync.mjs` も無く（`.ps1` のみ）、
**`~/.claude/skills/` 自体が存在しなかった**＝skill は一度も配られていない。上の「3段」に加えて2つ判明:

4. **凍結 .ps1 は自分自身も更新しない**（上の #2 の裏返し）。リポ側の `tools/onboarding-sync.ps1` を
   改善しても、SessionStart が動かすのは `~/.claude/hooks/` のコピーなので永久に古い。
   → リポ同期成功後に**凍結コピーをリポ最新版で置き換える**処理を .ps1 自身へ追加（PR #44・実測で 19B→13,478B に更新）。
5. **pwsh 7 が無いPCではルール同期だけが静かに死ぬ**。インストーラは
   `$shell = if (Have pwsh) { 'pwsh' } else { 'powershell' }` で hook を登録するので、
   その端末は **Windows PowerShell 5.1** で動く。5.1 は `[System.Net.Http.HttpClient]` を既定で解決できず
   `fetch failed: Unable to find type ...` → `return`。repo 同期は別 try なので生き残るため
   **「CLAUDE.md へのルール反映だけ」が止まり、症状が出ない**（§3.0.5 が頼りにしている
   「凍結フックでも CLAUDE.md 同期だけは動く」という前提は、pwsh 無しPCでは成り立っていなかった）。
   → `Invoke-WebRequest -UseBasicParsing` + TLS1.2 明示へフォールバック（PS 5.1 実行で CLAUDE.md 生成を確認）。

⚠️ `install-orgiast.ps1` は `Remove-Item $REPO -Recurse -Force` でリポを**丸ごと消して**置き換える。
開発機（`~/orgiast-claude-rules` は `Downloads\orgiast-claude-rules` へのジャンクション＝実体は作業ツリー）で
再実行すると未コミットの作業が消える。PR #44 で「`.git` あり かつ `status --porcelain` が空でなければ
削除せず `pull --ff-only` のみ」のガードを入れたが、**kim機での再実行は今も慎重に**。

## 人手ゼロで全PCを治す2層（2026-08-26 投入・PR #47/#49）

kim 指示「ユーザーが何も手を動かさず自動で実行されるように」に対する構成。**貼り付け依頼は廃止**。

- **層1: 中央キュー** `fleet-command.json` に `task=rules-resync` / `targets=all` /
  `runId=rules-resync-2026-08-26-skills` を投入。各PCが夜間03:15に1回だけ実行し Discord へ返す。
  実測: kim機で `fleet-poller.mjs` を実走 → `▶ **[kim-PC]** タスク『rules-resync』実行 (runId=…)` が
  実際に投稿され、同時刻の同期ログに `updated repository tools/rules/skills`。**キューは初期化以来
  一度も使われていなかった**（`task` が空のまま）ので、この経路は今回が初運用。
- **層2: ONBOARDING §3.0.5** を「そのPCのClaudeが自分で判定して自分で直す」手順に作り直した。
  判定3点（skill配備 / `tools/onboarding-sync.mjs` と `provisionKeys` / SessionStart に `.mjs`）。
  層1が届かないのは `tools/` に `.mjs` が1本も無い端末（`fleet-poller.mjs` すら無くキューを読めない）で、
  そこへ唯一届くのが CLAUDE.md 同期＝この節の文面。userは普通に Claude Code を開くだけ。

**収束は1〜2日かかる**: 各PCは自分のディスク上の *古い* poller で今夜動くため、
rules-resync は旧実装（＝凍結 .ps1）を叩く。それでも CLAUDE.md 同期は走るので §3.0.5 が届き、
翌セッションで自己修復 → 翌晩は新 poller で回る。

**旧 §3.0.5 が実質使えなかった理由**: 手順が `node ~/orgiast-claude-rules/tools/x.mjs` と書かれていたが、
**PowerShell は引数中の `~` を展開しない**ので Windows では必ず ENOENT。さらに raw から個別ファイルを
取ると依存（`env-kv` / `env-repair` / `is-entry` / `keyserve-alert`）で連鎖的に落ちる。
→ 復旧は**インストーラを取り直す1コマンド**に統一した。

**フリートの実在PC（Discord の日次自己申告＝動いた証拠。2026-08-26 時点）**: `DESKTOP-2D0R4LI`(kim開発機/このPC・
`REPORTER_LABEL=kim-PC`) / `DESKTOP-PPD5V8I`(=作業用011) / `DESKTOP-S3MPM6T` / `DESKTOP-63MQR3L` /
`DESKTOP-BDOAK99` / `DESKTOP-KQK2JG1` / `MacBook-Air` / `macBook.local` の**8台**。
`fleet-pc-map.json` は空なので**ホスト名→人の対応は不明**（シートD列は手入力で不整合）。
シートで最終報告が空の10行は「Claude未導入」か「報告が届いていない」かを区別できない。

⚠️ `fleet-poller.mjs` は runId を**実行前**に `.fleet-processed` へ書くので、タスクが失敗しても再試行しない。
また Discord 返信の要約は `/結果:|OK |NG |完了|エラー|error/i` に一致した行だけで、
onboarding-sync の出力は1行も一致せず**空になる**（実測）。成否を返信から読み取れないので要改善。

## 毎朝のフリート生存digest（2026-08-26 稼働・PR #50/#52）

「どのPCが復旧したか」を人が目視で突き合わせないための自動化。**Discord を読む認証情報がどこにも無い**
（webhook は書き込み専用／bot token はローカルにも GitHub Secrets にも無い）ため、**既に書き込んでいる
シート側を読めるようにする**方針を取った。新しい鍵はゼロ。

- `gas/fleet-status-sheet/WebApp.gs` に **`doGet`** を追加（`doPost` と同じ `FLEET_TOKEN`、
  ヘッダ解決は `fleetResolveColumns` を再利用、読み取り専用）。
  デプロイは既存 deploymentId へ `clasp deploy --deploymentId AKfycbwy… ` で **@6**（URL維持）。
- `tools/fleet-triage-report.mjs` … 24h以内/24-72h/72h超 に分類し Discord へ1通。純関数 `buildDigest` をテスト。
- `.github/workflows/fleet-triage.yml` … 毎日 `23 0 * * *` UTC（09:23 JST）。**このPCの電源に依存しない**。
- Secrets は `gh secret set` でローカル `~/.claude/fleet-sheet.env` から流し込み済み（人手ゼロ）。

**実走で踏んだ2つの罠（どちらも「緑なのに何も起きない」型）**:
1. GH Runner→GAS Web App の GET が **20秒でTimeout**（ローカルは数秒。redirect＋コールドスタートで遅い）。
   しかも例外を握り潰して exit 0 → **Actions は success なのに投稿ゼロ**。→ 60秒×2回リトライ、
   失敗時は Discord へ失敗通知＋`process.exitCode=1` で赤くする。
2. **GitHub Secrets の `DISCORD_COST_WEBHOOK` が死んでいた**（2026-07-18 登録のまま HTTP 404）。
   各PCのローカル `cost-reporter.env` の webhook は生きていた（HTTP 200 で確認）ので、それを
   `gh secret set` で差し替え。**中央(Actions)とPC側で webhook の生死がズレる**ことがある。

初回digestの実測: `✅ 24h以内に報告: 1台 — 古川PC(kim-PC)` / `🚨 72h超/未報告: 14台`。
※ シート由来なので **fleet-sheet.env が無いPCは「未報告」に見える**（＝停止と鍵未配布を区別できない）。

## 「誰が実行したか」を検証した結果と、報告経路の全滅（2026-08-26・PR #56 / #58）

kim の問い「シートに書いてある6名(木下真弓/大平沙織/山田千絵美/増田裕子/佐藤優奈/古川未歩)が
**実際に実行したか分からない**」に対する調査。Discord 報告チャンネル `1508437329247862794` の
直近300件を全走査し、ラベルごとの初回/最終出現を集計した（`orgiast-discord-bot-token.txt` + Bot API）。

- **申告日と同じ日に新しいPCラベルが初登場**していれば実行の証拠になる。8/17申告の3名に対し8/17に新規3台
  (`DESKTOP-63MQR3L` / `owner-PC` / `HP`)、8/18申告の2名に対し8/18に新規3台
  (`DESKTOP-BDOAK99` / `MacBook-Air` / `macBook`)。**木下真弓=`HP`(東邦2階HP)だけラベル名で確定**、
  他4名は台数と日付の一致による推定にとどまる（`fleet-pc-map.json` が空でPC↔人が未確定なため）。
- **8/24申告の古川未歩だけ検証不能**。理由は本人ではなく仕組み側:
  **8/21以降このチャンネルに報告を上げているのは kim-PC のみ**。
- 真因: webhook `1508767136301191329` が **2026-08-19 に Discord 側で削除**され(PR #46 のコミットに記録)、
  kim機だけ 8/25 に自動復旧。他PCは死んだURLを持ったままで、`cost-reporter.env` は
  **keyserve の配布対象外**だったため自己回復できなかった。→ [[feedback-secret-rotation-needs-client-refresh]]

**やった修正**:
- keyserve に `ORGIAST_KEYS_JSON_EXTRA3` を追加して `cost-reporter.env` を配布（10本→11本・本番デプロイ済）。
- `onboarding-sync.mjs` に `mergeEnvFile()`（PR #54 で別セッションが着手、PR #56 で完成）。
  **配布キーだけ値を更新し、PC固有の `REPORTER_LABEL` は `PRESERVE_LOCAL_KEYS` で保護**する。
  ここを全文上書きにすると全PCが同じラベルで報告して識別不能になる。
- `machine-identity.mjs` を追加し、報告本文の**ヘッダ直後**に
  `🖥 hostname=… / user=… / git=…` を出す（本文は1950字で切るので末尾だと長いPCで欠落する）。
  これで `fleet-pc-map.json` が人手ゼロで埋まり、この問いは次回から自動で答えが出る。
- シート**16行目(古川未歩/古川PC)のF〜O列は kim-PC の実測値**だった（機械が追記した行に人がA〜Eを書き足した）。
  `clearFleetMachineColumns` を GAS に追加してコマンドキュー経由で消去・read-back 検証済み。

⚠️ **収束条件**: メンバーPCが新 webhook を受け取るのは「そのPCで Claude Code を開く→凍結 .ps1 がリポ同期＋
自己置換→次セッションで .mjs が `provisionKeys()`」の連鎖が回った後。`onboarding-sync.ps1` には
keyserve 配布処理が無いので、**.ps1 のままのPCは1セッションでは治らない**。

## 残っている判断（kim にしか決められない）
新しい行は既存の `kim-PC(開発機/kim)` 行に紐付かず最下部に追記される。F列が注記付きで
送信ラベル `kim-PC` と完全一致しないため（推測マッチは他PCの行を上書きするので意図的にしない）。
さらに**実データが矛盾している**:
- kim-PC の実ホスト名は `DESKTOP-2D0R4LI`（送信データで確認）
- しかしシートでは `DESKTOP-2D0R4LI` が「作業用004民泊用」の行に入っている
- 一方 `kim-PC(開発機/kim)` の行は D列が「金功勇PC」
→ 「金功勇PC」と「作業用004民泊用」のどちらが現在の開発機かはデータから決められない。
kim の回答を得てから `fleet-pc-map.json` を埋め、既存行へ統合して重複を解消する。他9台も同様。

## 未対応
⚠️ シートが `anyone`=編集者のまま（URLを知れば社外の誰でも編集可）。orgiast.jp 内に絞るのを推奨。

## PC名の同一性は REPORTER_HOST で担保する（2026-08-26・PR #64 マージ済）

`REPORTER_LABEL` は他機の `cost-reporter.env` をコピーすると**他機の名前を名乗り続ける**。
シートは label を行キーにするので、コスト集計もシート行も別PCへ混ざる。
`cost-reporter.env` は PR #54 以降 keyserve が配布するので、同種のコピー混同は今後も起こりうる。

- `tools/reporter-label.mjs` の `resolveReporterLabel` が各PCに **`REPORTER_HOST`** を刻み、
  現 hostname と食い違ったら「他機からのコピー」と判定して label を自機名へ戻す。
  初回は既存ラベルを尊重して `REPORTER_HOST` だけ追記する（既存PCの表示名を壊さない）。
  自動修正したときはコスト報告に1行出す（名前が黙って変わらないように）。
- **不変条件**: `claude-cost-reporter.mjs` と `fleet-sheet-report.mjs` は**両方 `os.hostname()` を渡す**。
  片方だけ Windows の `COMPUTERNAME` を渡すと互いを「コピー」と判定して毎回書き換え合い、
  label が毎回変わってシート行が増殖する。旧コードは fleet 側だけ COMPUTERNAME だったので統一した。
- `upsertEnvValue` が末尾改行を落としていたのも直した（落とすと後から別ツールが1行追記したとき
  `LAST=v` と `NEXT=w` が同じ行に連結して env が壊れる）。
- **限界**: `REPORTER_HOST` が刻まれる前にコピーされたファイルは、初回に現ラベルを「正」として
  採用するので**遡って直らない**。ただしコスト報告に `hostname=` が載るので、
  同一ラベルが別 hostname から報告されていれば中央側で検出・修正できる。

## 未解決: シートの行が黙って空に戻る（2026-08-26 観測・要調査）

同日 04:34 のフリート生存digest は `✅ 24h以内に報告: 1台 — 古川PC(kim-PC)` を出していたが、
約6時間後に同じシートを読むと **古川PC の行は label も reportedAt も空**で、
digest を再実行すると 15台すべて「72h超/未報告」になった（digest ロジック自体は実データで正しく動く）。
つまり**一度書き込まれた行の内容が消えている**。`D列非一意` の既知問題と同根の可能性が高い。
報告が入っているのに「未報告」に見えると、今回のような「そのPCだけ通知が死んでいる」障害を隠すので、
GAS 側の行マッチングを hostname 基準にするか、上書き時に既存値を消さない実装かを確認すること。
[[project_orgiast_keyserve]]

## kim の回答（2026-08-27・上の「残っている判断」はこれで解決）
- **kim-PC = 実ホスト名 `DESKTOP-2D0R4LI`**（Windows設定画面のスクショで確定。MS-7C76）。したがってシートで対応するのは **`金功勇PC` / F列 `kim-PC(開発機/kim)` の行**。
- **`作業用004民泊用` 行の F列に入っている `DESKTOP-2D0R4LI` は人間の入力ミス**（kim 機のホスト名がその行に入っている）。放置すると、その行は本来の民泊用PCと永久に繋がらない（突合は「F列が埋まっている行は奪わない」保護があるため）。**F列を空にするのが正しい**。
- **`古川龍慶のノートブックコンピュータ` = 古川未歩さんのPC**（kim「たぶんそれでいい」＝確証ではないので、次回報告の `Gitメール` 列で裏取りできる）。`古川PC` 行は F列が空なので、対応表に1行足せば D列一致で収まる。

## 自己申告3列（2026-08-27 実装・デプロイ済み 2d9ef81）
`fleet-sheet-report.mjs` は元から `username` / `hostname` / `gitEmail` を送っていたが、シートに列が無く GAS が捨てていた。
**`OSユーザー名` / `実ホスト名` / `Gitメール` をヘッダ右端に追加**し、各PCが自分の身元を自己申告するようにした（kim 提案）。
これで「追記行が誰のPCか分からない → 対応表を人が推測で埋める」という運用自体が要らなくなる。
- `WebApp.gs` が**不足ヘッダだけを右端に冪等追加**（既存列の並び・内容は不変。失敗しても従来列の書き込みは成功する）。
- **突合ロジックは一切変えていない**（①F列がラベルと完全一致 ②D列一致かつF列が空 ③追記）。緩めると他PCの行を奪う。
- A〜E は人間の手入力のまま、O列の kim 手書きも保護。`gitEmail` は取得できない時 `未設定` と書く（空欄＝未取得と区別するため）。
- clasp push + 既存 deploymentId へ再デプロイ済み（URL維持）。実送信の read-back で `uers / DESKTOP-2D0R4LI / kim@orgiast.jp` が入ることを確認。

## 索引の要約
- D列非一意、O列kim保持。`~/.claude/hooks/`凍結コピーは自己更新せず、REQUIRED_HOOKSで発火

## 2026-08-30: 書き込み先が台帳へ移った（PR #153）
このシートの稼働状況タブ（実名 `Untitled`）と `拡張機能監査` タブは
**「オージャスト クラウド契約・プロジェクト台帳」(`1soai_gMbH0C-67J8680Y26Y7KJWkV87sFZxCgDQ2BbI`)** へ移設され、
台帳側で `PC稼働状況` に改名された。Script Property `SHEET_ID` が台帳を指すので、
`fleet-sheet-report.mjs` / `fleet-liveness.mjs --post-sheet` / 拡張機能監査 の**送信側は無変更**で台帳へ入る。
旧シート `14B_vaAr-…` は参照用に残っているだけで**更新されない**（タブは `【移行済】…`）。
詳細と冪等な移行コマンド `unifyIntoCloudLedger` は [[project_cloud_ledger_sheet]]。
