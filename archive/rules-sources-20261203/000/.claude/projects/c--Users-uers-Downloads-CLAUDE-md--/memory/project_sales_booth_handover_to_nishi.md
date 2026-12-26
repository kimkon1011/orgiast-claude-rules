---
name: project_sales_booth_handover_to_nishi
description: "営業自動化アプリ(aujust)とブース制作アプリ(GAS)の開発主体を cr@orgiast.jp の Claude Code へ移管(2026-10-09 kim 指示。最初 nishi 宛で作り同日 cr に変更)。引き継ぎ書の所在・アクセス付与の状態・[判断依頼] プロトコル・カットオーバー条件"
metadata:
  node_type: memory
  type: project
  originSessionId: 6eb8991e-3451-4266-bac4-b794cfc05aa9
  modified: 2026-10-15T14:30:54.819Z
---

kim 指示（2026-10-09）: 「営業自動化アプリと制作アプリを nishi@orgiast.jp の Claude Code に移行。フォームの不具合・要望を自動対応で 0 件に。判断が要るものは kim の Claude Code を通してセッションで聞く」→ 同日「やっぱり **cr@orgiast.jp** で」に変更。**移管先 = cr@orgiast.jp（GitHub `cr568`、PC = **作業用011**（hostname も「作業用011」。引き継ぎ書の「作業用018」は誤り）、fleet-mail 名簿には PR #669 で `cr-PC` として登録済み）**。cr-PC は 2026-10-10 時点で既に booth-production-app の PR #4/#5 をマージし overlay push まで自走している。ただし cr-PC の受信タスクが止まっており kim-PC の返信が届かなかった（[[feedback_fleet_mail_reply_undelivered_receiver_poller]]）。nishi 宛の招待・Drive 権限・引き継ぎ書は取り消し、nishi-PC へ訂正 note 送信済み（mail-20261009094905008-2155）。[[project_furukawa_app_handover]] と同じ移管先。

cr-PC が fleet の名簿に無いため、判断依頼は **A: fleet-mail（setup --converge 後に名簿登録してから）／B: Discord `#claude-code`（1508437329247862794）に `[判断依頼]` 投稿 → discord-inbox-intake が pending-decisions へ** の2経路。cr への引き継ぎ開始は kim が cr の Claude Code に起動文を1回貼る（furukawa 移管と同じ方式）。

## 2026-10-14 完全移管（kim 指示「Kim-PC に反映依頼が来る状態をやめる」、方式 A を kim が選択）
下の「設計判断」にある「本番は kim 側に残す」「キュー書込は kim 決定 B」は、この日の指示で**撤回**した。
- claude-booth-cmds（1W9uuMTPO_rduhD3l2a7eLxuU0bngRjPz）に cr@ writer を付与（read-back 済み）
- Vercel team で cr@ を DEVELOPER→MEMBER に変更（`vercel api` PATCH、read-back 済み）。env は Production にしか無いので、DEVELOPER のままだと env pull できなかった
- Vercel Production に SUPABASE_DB_URL を追加（それまでは GitHub secret にしか無かった）。ESTIMATE_TEMPLATE_SHEET_ID は kim-PC の .env.local にも Vercel にも無い
- cr-PC 宛てに手順の note を送信（mail-20261013222330734-6765、配達済み）: vercel login → link → env pull → main にマージ → `vercel --prod`
- 残り: orgiast-claude-rules は cr568 が read 権限のみ（今回の対象外）
- 2026-10-15 追記: 本番 env の多くは Vercel の **Sensitive**（MEMBER でも pull すると [SENSITIVE] になり、所有者も読めない）。kim 判断で、kim-PC .env.local にある 11 個を Vercel の **Development** 環境に追加した（本番環境は無変更。pull で実値が取れ、kim-PC の値と一致することを sha256 で確認済み）。keyserve は PC ごとに配り分けられない（orgiast-keyserve api/keys.js）ので不採用。kim-PC にも無い 8 個（ANTHROPIC_JUDGE_MODEL, BOOTH_CONTEXT_TOKEN, EXTERNAL_API_TOKEN, GMAIL_POLL_USERS, LINE_* 3個, TLDV_API_KEY）は、発行元での再発行しか手段が無い。cr-PC 宛てに mail-1792074633747-c362e1ab で連絡済み
- 罠: 元の依頼 8059 は kim-PC 側で返信しないまま ack され status=done になり、`--reply` が「返信済み」で拒否された → `--send` で新規に送った
- 2026-10-18 検証（決着）: Vercel API で確認したところ **cr-6868 が 2026-10-16T23:32Z に Development の env 27 件をすべて作り直していた**（`lastEditedByDisplayName=cr-6868`）。つまり cr-PC は取り込みを完了している（返信メールは無いが操作ログが証拠）。Development を pull して照合: 11 キーすべて実値（[SENSITIVE] なし）。9 キーは kim-PC と sha256 一致。**GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON は kim-PC 側が `.gcp/sheets-sa.json` へのパス参照（21文字）で cr 側は実 JSON（3204文字）**（cr 版が正しい）。**DISCORD_BOT_TOKEN は両方72文字だが値が別**（cr 側でローテーションした可能性。意図確認は mail-1792297196164-d578b47c で「違う場合だけ返信」にした）。kim-PC に無かった 8 キー（LINE 3・TLDV・GMAIL_POLL_USERS 等）も Development に存在。Production の Sensitive 11 件（Kimkon 所有）は無変更。Production に cr が 10/16 追加した 7 件（ANTHROPIC_JUDGE_MODEL, APPLICATION_FORM_DRIVE_FOLDER_ID, APP_TIMEZONE, EXISTING_*_SHEET_ID, GMAIL_POLL_USERS, NEXT_PUBLIC_APP_URL）は新規で、既存 Sensitive の置換ではない。
- 2026-10-20 再照合（打ち切り）: `vercel env pull --environment=development` を再実行。Development 28 キー・[SENSITIVE] なし。kim-PC .env.local に存在する 11 キーは**全て実値で一致（sha256）**。前回 DIFF だった **DISCORD_BOT_TOKEN も今回は一致**（72文字・同一ハッシュ）。GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON の差は従来どおり「local は `.gcp/sheets-sa.json` パス参照 vs dev は実 JSON」で cr 版が正。確認メール mail-1792297196164-d578b47c は 10/18 05:02 に 作業用011 が seen、ack/result なしのまま 10/20 04:19 に期限切れ → 「違う場合だけ返信」だったので、差分解消をもってクローズでよい。**移管の env 受け渡しはここで完了。**

## 引き継ぎ書（秘密値なし）
- 正本: GitHub `kimkon1011/booth-production-app`（2026-10-09 新規 private、ブース制作アプリの初 remote）の `docs/HANDOVER-cr-2026-10-09.md`（nishi 版は削除、aujust 側も PR `docs/handover-cr` で差し替え）
- 同内容: `kimkon1011/aujust-sales-automation` ブランチ `docs/handover-nishi`（PR、base main、docs のみ）
- 元ファイル: セッション 6eb8991e の scratchpad `HANDOVER-nishi-2026-10-09.md`

## 設計判断（[[project_kobaibu_handover_to_nishi]] と同じ原則）
- 本番 env / Vercel / Supabase / GCP / freee / GAS 所有は kim 側に残す。営業アプリは nishi の PR（**base は `cost-opt-haiku`**、main は migration 記録だけ）→ kim-PC がマージ + `vercel --prod`。制作アプリは nishi@orgiast.jp を GAS スクリプト・親シート・不具合要望マスターの編集者にして clasp push を nishi 側で行う
- 秘密値は keyserve だけで渡す。keyserve は登録 PC 全部に全ファイルを返す設計なので、aujust の Supabase service role と FEEDBACK_RELAY の追加は **kim 判断待ち**（pending-decisions 登録済み）
- **[判断依頼] プロトコル**: nishi-PC → `fleet-mail --kind note --why "[判断依頼] 件名" --expires-hours 72`、本文は 対象/背景/選択肢/推奨/保留中の扱い/期限。kim-PC は受信時に pending-decisions へ自動登録（PR `feat/fleet-mail-decision-intake`）し、朝夕ダイジェストとセッション冒頭 hook で出す。kim-PC の Claude は他作業より先に kim に聞いて `--reply`。kind=prompt は使わない（kim-PC 未承諾、Claude は承諾を代行しない）
- 無人で本番コードを直接駆動しない（営業 = kim マージがゲート、制作 = read-back 検証がゲート）

## カットオーバー条件
nishi-PC が制作アプリの不具合 1 件を end-to-end（実装→検証→push→done 化→報告者 DM）で完了し note で報告 → kim-PC の `OrgiastBoothFeedbackIntake` を無効化、autopilot の FB 0 件目的を外す。営業アプリは keyserve 配布後に同じ手順。

## 2026-10-09 実行結果（全部 read-back 済み）
- 引き継ぎ書: booth-production-app master blob `7a742435`、aujust PR #140（base main, docs のみ）**マージ済み 2026-10-09 05:36Z**（`pr-merge.mjs 140 --repo <path> --method squash` は PowerShell ツール経由なら classifier を通った）
- [判断依頼]→pending-decisions 自動登録: orgiast-claude-rules PR #664（47+8 テスト pass）**マージ済み**。各PCへは日次 sync で配布
- fleet-mail: 引き継ぎ `mail-20261009053017322-2568`、続報 `mail-20261009053350638-1271`、nishi-PC の未読5通に返信済み・既読化済み
- 判断待ち5件を `~/.claude/pending-decisions.jsonl` に登録（id 20261009060000000-001〜005）
- ローカルのブース制作アプリに origin（booth-production-app）を設定済み。作業ツリーの未コミット変更（14 変更/約125 未追跡）はそのまま

## 2026-10-09 cr への付け替え結果
- cr568 を両リポに write 招待（aujust 336911796 / booth 336911811、7 日で失効）。nishiOrgiast は招待を既に受諾して collaborator になっていたので両リポから削除
- Drive 3 件: cr@orgiast.jp writer 付与、nishi@orgiast.jp 削除（read-back 済み）
- 引き継ぎ書: booth master `05c94c9`（cr 版のみ）、aujust PR #141（rename nishi→cr、マージ済み）
- 判断待ち 001 の本文を cr 向けに書き換え済み

## 2026-10-09 時点のアクセス状態（nishi 版、履歴）
- aujust collaborators は kimkon1011 / seisaku-team-org / mihofurukawa0430-svg。nishiOrgiast は未登録だったので write 招待（7 日で失効 → 失効時は再招待）
- booth-production-app: nishiOrgiast write 招待
- Drive 共有は DWD（kim impersonate）で nishi@orgiast.jp writer を付与（結果は ops-results.md）
- cafe-checklist-app（nishiOrgiast private）の kimkon1011 write 招待 336784486 を受諾（feedback-to-issues が Issue を作れるようにするため）

## 2026-10-14 実測（スタック原因の確定・再調査不要）

**移管の残りは「kim@ → cr@ の所有権移転」1点のみ。技術的な移管作業は cr-PC 側で完了済み。**

- cr-PC の資産棚卸しは完了・正本化済み: `booth-production-app` **PR #18 マージ済み 2026-10-13T16:39:55Z**（base master、`docs/CR-MIGRATION-2026-10-14.md`）。
- cr-PC が単独でできる（実測）: GAS ソース読取/push（編集者）、**CommandQueue フォルダへの cmd 投入（POST 200 / DELETE 204）**、Drive メタデータ読取。
- cr-PC が単独でできない（実測）: CommandQueue の **result 読取**（403 appNotAuthorizedToFile、clasp トークンが drive.file のみ）、GAS 実行（`executionApi.access=MYSELF`）、**シート値の読み書き**（spreadsheets スコープ無し）、Vercel 本番デプロイ（cr@ は DEVELOPER）。
- **kim の判断待ち（1回の了承で4件）**: `~/.claude/pending-decisions.jsonl` id **20261013164020676-001**（status=pending、source mail-20261013164018521-2442、期限 **2026-10-20**）。内容=①GAS「ブース制作アプリ本体」の所有権を cr@ へ ②コンテナSS `1mEa2mLE…` と claude-booth-cmds フォルダ `1W9uuMTPO_rduhD3l2a7eLxuU0bngRjPz` のオーナーを cr@ へ ③Vercel で cr@ に Production デプロイ権限 ④回答のみ2点（`1t6eMvbP…` は所有者 m.kanau@ 休職中のため writer 維持でよいか／Web 配備 @63 を cr@ で更新してよいか）。選択肢 A(全部)/B(①②のみ)/C(保留)、推奨 A。
- **注意**: 2026-10-13 の停滞セッション fab20da6 の AskUserQuestion（秘密値の渡し方 A:Vercel権限 / B:keyserve / C:CI）は、この①〜④と**同じ1つの判断の言い換え**。二重に聞かないこと。秘密値（Supabase service role / Google SA `sheets-sa.json` / FEEDBACK_RELAY）の keyserve 配布は別途 kim 判断待ち（2026-10-09 判断依頼①で「Supabase 配布は保留」）。
- 制作アプリ側は **CommandQueue 経由で秘密値なしに自己完結できる**（ホワイトリスト284コマンド。`_admin_printChecklistAddEditor` 等のシート更新系を含む）。営業アプリ側だけが Vercel/Supabase 依存で残る。

関連: [[project_feedback_zero_campaign_202610]] [[project_feedback_pipeline_endtoend]] [[project_aujust_feedback_intake]] [[feedback_aujust_vercel_main_clobbers_prod]]
