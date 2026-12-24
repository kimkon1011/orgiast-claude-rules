---
name: project_aujust_dunning
description: aujust営業アプリの督促機能(申込書/前金請求書/入金)。案件一覧マスタのV/W列は見積シートと同期していない罠
metadata: 
  node_type: memory
  type: project
  originSessionId: af0c9eda-d616-4bd4-8131-6e1fb561081c
  modified: 2026-09-02T18:11:34.211Z
---

aujust-sales-automation の**滞留督促**（2026-09-02 kim 依頼「申込書をもらうのと前金の請求書発行がいつも遅れる。管理して社員にプッシュしたい」）。PR #93、ブランチ `feat/dunning-apply-invoice`。

**判定の一次ソース = 各案件の見積シート `管理画面（正式）※シート名変更禁止` の2行目**（＝前金の請求行。`C2` が `..._前金`、`C3` が `..._残金`）。`N2` に印＝前金請求書 発行済み / `O2` に印＝入金済み（kim 確定）。列は `L=営業 M=制作 N=請求書発行 O=入金確認`（[[project_mitsumori_kanri_gamen]] のセル構造と一致）。

**⚠ 罠: 案件一覧マスタ(14RC6og)の `T=営業` `V=請求書発行` `W=入金確認` は IMPORTRANGE ではなく静的値で、見積シートと同期していない。** 実測: 見積シート `1HrwX-_dbAl9Y54uIK81JgCfe_CiwS2ACcGOLFG8aVLM`（医療法人阡周会）は `N2="○"` なのにマスタ側 V は空。`F列` に `管理画面（正式）…!A2:AE2` と範囲が書いてあるので IMPORTRANGE に見えるが、`valueRenderOption=FORMULA` で読むと数式は無い。**マスタの V/W から請求状況を判断してはいけない**（B列の受注判定と T列の担当フォールバックにだけ使う）。この誤解で最初「未発行42件/未入金19件」と見積もったが、実際は督促対象5件だった。

**API コストを増やさない作り**: `scripts/sync-estimate-amounts.ts` が毎晩01:00に全見積シート(802件)を `E2:P13` で1回 get している。**レンジを `D2:P13` に広げるだけ**で D(発行日)/F(請求日)/L(営業)/N/O が同じ1コールで取れる＝Sheets API 呼び出し増ゼロ。ただし **`valueRenderOption` を足してはいけない**: `UNFORMATTED_VALUE` にすると粗利が `649,386` → `649385.9199999999` になり既存ダッシュボードの数字が動く。既定(FORMATTED)でも日付は `2026/07/31` と綺麗に取れる。

**印のパース**: 実データに `○ 〇 ◯ ⚪︎` と自由文（`"○\n請求額：残金…"`）、`不要`/`経理確認不要`/`8/3失注のため発行ストップ：佐藤`、`#REF!` 24件が混在。判定順は `#REF!`→印→不要→未。

**非自明な落とし穴（実データ検証で潰した）**:
- **`kanri_synced_at` が null の案件を「未発行」と判定してはいけない**。sync は同一見積URLを共有する複数dealのうち代表(primary)にしか書かないので、非代表63件は `kanri_*` が null のまま。`parseMark(null)="未"` で全部「請求書未発行(滞留523日)」に化けた。64件→5件になった。
- 段階（申込書/請求書/入金）は**独立判定**にする。「最も手前の1段階だけ」にすると、申込書の記録が未導入の既存受注では請求書・入金の遅れが永久に隠れる。
- 申込書段階は `DUNNING_APPLICATION_SINCE`(既定 2026-09-01) で開始日を切る。切らないと初日に既存受注が全件「申込書未回収」になる。
- **退職者(竹市/大坂/岩本/氏家 — `scripts/check-departed-staff.ts` の NAMES)は `staff_members.is_active` が true のまま残っている**。Discord ID を seed すると督促DMが退職者に飛ぶ。DM先は `is_active=true` + 退職者除外が必須。
- 申込書のメール自動検知でキーワード `契約書` は **NDA(秘密保持契約書)を拾う**。NDA を受領扱いにすると督促が止まるので除外語に `秘密保持/機密保持` と単語境界の `\bnda\b` を入れる（`nda` の部分一致は `Standard` を巻き込む）。

**担当営業のデータが無い**: `deals.sales_owner` は受注228件中ほぼ null、見積L2も空が大半、マスタT列で補完しても担当が判明するのは32件。DM が届くのは実質数名で、残りは責任者チャンネルの「担当未設定」に出る。**仕組みではなくデータの問題**。Discord ID を突合できた在籍者: 金功勇/佐藤優奈/田中克利/古川未歩/百瀬かなう（高寺奨は `staff_members` に行が無く、Discord ID は `1265993053035040768`）。

**送信先**: 責任者グループ `1427460546030207087` / 営業通知 `1496061234976657458` / 請求書発行（営業＋経理）`1382863987259080835`（未使用）。申込書の Drive 保存先 = マイドライブ「作業ファイル/申込書」`10uOOHt64yG_oUx4iRiS4V7Jnbu5nWubJ`（Vercel production に `APPLICATION_FORM_DRIVE_FOLDER_ID` 設定済み）。

**`staff_members` の正本は2つの Google シートで、DB直挿入は無意味(2026-09-03 追記)**: `scripts/sync-staff-from-sheet.ts` が
社員シート(`1HZ-H7uY_dhtapgncXQUbIl1I-VUYmGGt7ld6RgBADXs` シート3)とアシスタントシート(`1kQnFUMIN8Ap1YJtnm6Lvu15SaZ0d2Po7beSbvZdy4-M`
ログイン許可リスト)をemail-keyedでupsertし、**シートに無いemailは`is_active=false`に落とす**。よって「DMが届かない社員」を直接
`staff_members`にinsertしても次回sync(nightly想定)で即失効する。追加すべきは正本シートの方。高寺奨(受注5件担当、Discord ID
`1265993053035040768`判明済み)は両シートを実読みして「高寺」0件ヒットを確認済み——**在籍中なら追加漏れ、退職済みなら対応不要**の
どちらかで、無人セッションが在籍事実を断定できないため実装を見送りkim判断待ちにした([[feedback_never_assert_unverifiable_facts_autonomously]]
系の判断)。この2シートのIDと列構成(社員=A№/B姓/C名/Eフルネーム/Fmail、アシスタント=Aemail/Brole/Cname)は
`GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON`(.env.localは相対パス`./.gcp/sheets-sa.json`を指す。この鍵ファイルは`aujust-sales-automation`
クローン側にのみ存在し`aujust-deploy`クローンには無い、要コピー)のSAで読み取り専用チェック可能。

関連: [[project_aujust_estimate_amount_source]] [[project_mitsumori_kanri_gamen]] [[project_aujust_yomi_forecast]]

---

## 追記 2026-09-06/12: 督促の「担当者」まわりの実測（DM が届くかを決める部分）

**宛先の解決順は `sales_owner` が先勝ち**:
`src/lib/dunning.ts` は `ownerName: deal.sales_owner?.trim() || deal.kanri_sales_owner?.trim() || null`。
`kanri_sales_owner` だけ直しても `sales_owner` に値が残っていると**そちらが宛先になる**ので、担当を付け替える時は両方を見る。

**データ品質（2026-09-06 実測 / deals 6981件・非archive 1448件）**:
- `sales_owner` に**日付が入っている行が37件**（非archive 19件）。該当案件の督促は「担当= 2026-01-21」のような宛先になり永久に誰にも届かない（未修正）
- **非archive 1448件のうち951件は担当欄が両方とも空**。現在の督促5件のうち4件が「担当未設定」なのはこれが理由
- `staff_members` は全3747件。**Supabase の select は既定1000行で打ち切られる**ので、件数は
  `select("*",{count:"exact",head:true})` で取ること（これを怠って「discord_user_id 保有は2人だけ」と誤答した）

**担当名の正規化を実施（kim 指示・DB 直更新、read-back 済み）**:
| 旧値 | 新値 | 件数 | 根拠 |
|---|---|---|---|
| 横山真也 / 阿部有希子 | 百瀬かなう | 8 | kim「退職。退職者はすべて百瀬に」 |
| 山田 | 金功勇 | 4 | 姓のみで特定不能（山田姓の在籍アシスタントが26名）。全件失注 |
| 金 | 金功勇 | 3 | 名簿に email 空・is_active=false の「金」行。金功勇の表記揺れ |
| こちらを使う | 百瀬かなう | 2 | 人名ではなくシート上の注記が担当欄に混入したもの |

**この DB 直更新が夜間同期で戻らない根拠**: `kanri_sales_owner` を上書きするのは
`scripts/sync-estimate-amounts.ts:204`（見積シート値で無条件上書き）だが、**これは cost-opt-haiku 版にしか無い**。
毎日01:00に実際に走る `estimate-amount-sync.yml` は schedule なので **main のコードを使い、main 版はこの列に触れない**。
→ 将来 cost-opt-haiku を main へ寄せると**シート値で上書きされて旧担当名が復活する**。[[project-aujust-two-branch-trap]]

**通知先**: 責任者グループに加えて「請求書発行（営業＋経理）」チャンネル `1382863987259080835` へも
前金請求書未発行・入金未確認だけを投稿する（申込書未回収は営業の話なので流さない）。PR #94。
督促本文の見積リンクは `toWorkspaceUrl()` で `/a/orgiast.jp/` を挟む（PR #97）。

## 追記 2026-09-14: `sales_owner` の日付混入の**根源を一次ソースまで確定**（実装は未着手）

**根源は DB でも取込ロジックの列ズレでもなく、取込元シートの「営業担当」列(K) 自体に日付が入っていること。**
実測（2026-09-14 04:55）: 日付様 `sales_owner` = **40件（非archive 22件）**。`system_of_record="sheet"`、
`sheet_row_id` = `営業進捗管理…!<行>`。Sheets API でその行の実セルを読むと、
「営業進捗管理_自動更新なし」行208 = `2026-05-11` / 行81 = `2026-07-08`、
「営業進捗管理シート_改善(0416)済み」行201〜205 = `2026-02-10` 等、**シート側が日付**。
→ **シートに真の担当名は存在しない＝復元すべき真値は無い。よって正解は「日付を弾いて null にする」**（推測で人名を埋めない）。

**ガードの穴**: `src/lib/deal-validation.ts:74 sanitizeSalesOwner` は `PROGRESS_VOCAB`（未対応/商談中/受注/失注…）だけを弾き
**日付は素通し**。`sheets-sync.ts:463` は `cell("営業担当")` を**ヘッダ名**で解決しているので列ズレではない（＝シートが汚い）。

**⚠ サニタイザだけでは既存行は直らない**: `sheets-sync.ts:561` が
`if (p.sales_owner == null && ex.sales_owner) delete p.sales_owner;`（＝シートが空なら既存値保持・null上書き禁止）なので、
`sanitizeSalesOwner` を直しても**既存の日付は保持される**。既存40件には別途の修復スクリプトが必須。

**base ブランチ（two-branch-trap の実測再確認）**: `origin/main` の dunning は
**`.github/workflows/dunning-push.yml` のみ**で、`src/app/api/cron/dunning-push/route.ts` / `src/lib/dunning.ts` /
`supabase/migrations/0066_dunning.sql` / `src/lib/__tests__/dunning.test.ts` は **`origin/cost-opt-haiku` 側にしか無い**。
アプリを直す PR は **cost-opt-haiku 宛て**にすること（main から切ると route が無い）。

**同種の「宛先にならない値」**: `sales_owner` の `"-"` 37件・`"未対応"` 68件、および `deals.progress` への日付混入
（例 上記 行208 の progress も `2026-05-11`）。**同じ取込事故の別面**だが、2026-09-14 の是正は日付に限定し、
これらは kim 判断待ちとして起票するに留めた（無断でスコープを広げない）。

手順と実測の全量: `~/.claude/auto-session/runs/2026-09-14-31.summary.md` / `~/.claude/next-session.md` の該当ブロック。
関連: [[feedback_never_assert_unverifiable_facts_autonomously]]

## 追記 2026-09-14: 督促 cron が初めて成功し、残欠陥が「Discord 403」と確定した

- **督促 cron は 2026-09-14 05:20 JST に初成功**（`gh workflow run dunning-push.yml --ref main` → run 34780470217 / 13s / success）。同日 05:03 の同型 run は HTTP 500 で failure だった。修正 = PR #108（base **cost-opt-haiku**、squash 2b63274、本番 `vercel --prod` = dpl_36M3YpE7RWssU7R7tr79AuQRhtEd）
- **`dunning_notifications` に初のレコード**（`sent_on=2026-09-14` が5件。09-02 の投入以来ゼロだった）
- **残欠陥 = チャンネル投稿のみ Discord 403 `Missing Access` (code 50001)**。責任者グループ `1427460546030207087` と請求書 `1382863987259080835` への POST が 403 で落ちる一方、**担当者DM（百瀬かなう）は `dmSent:1` で成功**。→ token 自体は有効で、bot がこの2チャンネルに投稿できない（チャンネル権限 or guild 所属）。**「tanom-bridge は ADMINISTRATOR」という以前の確認は別 bot を MCP 経由で見た可能性があるので、token と bot id を突合してから権限を語ること**
- 修正で **`errors[]` がレスポンスに載る**ようになったのが効いた: 500 のときは空ボディで原因不明だったのが、いまは失敗理由が Discord の生メッセージで返る。**#108 以降は「500 で無言」ではなく「200 + errors[]」で返る**ので、次に督促を疑うときはまず `errors[]` を見る
- ⚠️ 3日重複抑止のため、**手動 dispatch すると同日 09:00 の定期実行は items=0 になる**（新ガードで投稿もエラーも出ない）。403 の再実測は翌営業日の定期実行まで待つのが最短

## 追記 2026-09-17: 督促が届かない原因は「403」から「本番にルートが無い」に入れ替わっていた

**Discord 403 は解消済み**（tanom-bridge に両チャンネルの overwrite `allow=23552` が入っており、
自トークンでの `GET /channels/<id>` が両方 200。[[reference_aujust_discord_bot_tanom_bridge]]）。
代わりに **2026-09-17 01:52Z の定期実行が curl (22) / HTTP 404 で failure** していた。

**真因**: 09-16 16:22 JST の CLI 本番デプロイ(`dpl_J7rcSq2RxXcv9JjtXidwcaZYvVM3`)が
**`cost-opt-haiku` 限定ルートを含まないビルド**だった（`src/app/api/cron/dunning-push/route.ts` は
`origin/cost-opt-haiku` にしか無い＝`git ls-tree origin/main` で0件を実測）。
`vercel.json` の `git.deploymentEnabled.main=false` は**両ブランチに入っており自動デプロイは止まっている**ので、
これは GitHub 連携の事故ではなく **人/セッションが main 系チェックアウトから `vercel --prod` を打った**事故。
[[feedback_aujust_vercel_main_clobbers_prod]] の再発形。

**見分け方（次に督促を疑ったら最初にこれ）**: `/api/cron/dunning-push` が **404 ならルート不在（デプロイ事故）**、
**401 ならルートは在る**（同じ本番の `/api/cron/daily-notifications` は 401 なので対照に使える）。
ワークフローが success でも `errors:[]` かつ `items:[]` なら dedup、curl exit 22 なら 404。

**復旧**: `git worktree add --detach <tmp> origin/cost-opt-haiku` → `.vercel` をコピー → `vercel --prod --yes`。
2026-09-17 に実施し `dpl_AEpKePThGb4gXR37tzeSmgCaJnG2` が Ready／本番 alias を保持。
その後の手動 dispatch (run 35193301326) は **success / `errors:[]`** でルート復活を実測。

**dedup の窓は3日・`route.ts:63`**: `since = 今日-3日` で `dunning_notifications.sent_on >= since` を引き、
該当 `deal_id::stage` を当日の対象から外す。**09-14 に通知した案件は 09-17 まで抑止され、09-18 に再び出る**。
`?dryRun=1` は `allItems`（dedup 適用前）を返すので滞留の実数はこちらで見る。
→ **「手動 dispatch で items:[] だった」は「滞留が無い」証拠にならない**。
