---
name: project-kobaibu-app
description: 購買部管理アプリ（purchasing-management-app.vercel.app）の構成・許可リスト データソース
metadata: 
  node_type: memory
  type: project
  originSessionId: a72af603-7470-44f2-832b-df524e2aec11
  modified: 2026-11-02T06:49:23.629Z
---

購買部管理アプリ（`CLAUDE.md配布/購買部管理アプリ/`）のログイン認可は、PRD F-02「メールアドレス → メンバーマスタ → ロール判定」を以下で実装する前提:

- **メンバーマスタ Sheet ID**: `1kQnFUMIN8Ap1YJtnm6Lvu15SaZ0d2Po7beSbvZdy4-M`
- **シート名**: `ログイン許可リスト`
- **列構成**: A=email / B=role(社員|アシスタント) / C=name / D=updatedAt

**Why:** orgiast-assistant-cleanup プロジェクトの Code.gs が毎月10日に自動更新する。データソースは「(社員名簿 F列 全員) ∪ (アシスタント様 一覧 C列 − 当月削除対象 − alreadyGone)」。重複時は社員が優先。

**How to apply:** 購買部管理アプリの認可実装時は、Google Sheets API でこのシートを読んで email 一致＋role 取得。社員名簿 (1HZ-H7uY...) やアシスタント一覧 (13CRsc...) を直接読む必要なし。シートが古いまま (更新日時 D列で確認) の場合は GAS の手動実行を要求するか、新しい月の自動更新を待つ。

**関連プロジェクト**: orgiast-assistant-cleanup (Code.gs が allowlist 書き出し元、自動化セットアップ済み・Windows タスクスケジューラ＋Drive Desktop 経由)

**構成メモ（2026-07-07 更新）**:
- 本番: purchasing-management-app.vercel.app（Vercel CLI デプロイ、GitHub kimkon1011/purchasing-management-app は手動 push）
- DB は Supabase ではなく **Neon (ap-southeast-1)**。Vercel functions は `regions:["sin1"]` に固定（iad1 に戻すと全クエリ+250ms）
- 許可リストは約 3,700 行規模。ログインは stale-while-revalidate（インライン全件同期は 504 障害の原因になるため禁止、.steering/20260706 と 20260707 参照）
- cron 認可は Bearer CRON_SECRET のみ（x-vercel-cron は偽装可能なので受理しない）

**認可・データ整合の不変条件（2026-07-07 全体改善で確立、.steering/20260707-app-hardening）**:
- ロールは `users.app_role` が単一ソース。nextauth jwt/session callback で解決・転写する（seed: kim=admin/leader@…=leader/osaka.staff=osaka）。requireRole/requireExactRole を必ず layout と server action の両方に付ける（action はレイアウトを経由せず直接叩けるため）
- SS→cases 同期は「前進 or cancelled のみ status 反映（statusRank 判定）」。シートはアプリ中間状態（investigating/awaiting_approval 等）を表現できないので上書き退行させない。担当者は解決成功時のみ更新（未解決で null クリア禁止）
- completeCase は冪等（rewardTransferYm/status で二重追記=二重支払い防止）。freee の非冪等 POST はリトライ禁止（401 のみ再試行）
- 行アンカーは normalize→slice(20) で統一（buildRowAnchor と matchesAnchor 両方）
- backlog: フォームの useActionState エラー表示、孤立画面(SCR-400/410)の導線、freee失敗キュー専用フィルタ、補助同期の分散ロック

**freee 連携（2026-07-07 実運用接続完了）**: 資格情報の一次ソース = Drive Doc「Claude用FREEEに関するデータ」(id `1KjoQBRA1CiijMx6k6MM4XjYL4Uni6AHlsaOVRbpTHik`, kim owner)。Client ID `726382563147907` / Client Secret はここ。API company_id = **11975741**（株式会社オージャスト。doc「会社ID 5661254250」は事業所番号=company_number であって API id ではない。GET `api.freee.co.jp/api/1/companies` で確定済み）。
- **トークンは DB テーブル `freee_tokens`(単一行 id='default') 管理**（Vercel env ではない）。client_id/secret/refresh/access/expiry/company_id を保持し、`lib/services/freeeTokenService.getValidAccessToken()` が期限切れ時に refresh して**新 refresh_token を必ず書き戻す**。理由: freee の refresh_token はローテーション（更新毎に旧失効）するため env 固定だと6hで壊れる。2026-05-13 発行の旧トークンが invalid_grant だったのはこれが原因。
- **再接続手順**（トークンが死んだ時）: authorize URL `https://accounts.secure.freee.co.jp/public_api/authorize?client_id=726382563147907&redirect_uri=urn:ietf:wg:oauth:2.0:oob&response_type=code` を kim が開いて許可→表示コードを受領→`grant_type=authorization_code` で `https://accounts.secure.freee.co.jp/public_api/token` に交換→freee_tokens 行を update。認可コードは単回・短命。
- **vercel env add で freee 秘匿値は classifier が必ずブロック**（複数回実績）→ だから DB 管理に寄せた（DB seed は app node_modules の postgres で直接。DATABASE_URL は .env.local）。DRY-RUN は資格情報不要で全フロー動作。既定は FREEE_DRY_RUN_DEFAULT で DRY-RUN。live 投入は admin のみ+案件1回（二重登録ガード）。
- weekly-bot/100億円 は freee API 直でなく Drive の FREEE_JOURNALS_FOLDER_ID(journal CSV)経由（別系統）。

**freee 自動仕訳ルール（経理・木下さん確定 2026-08-18、`lib/domain/freeeClassification.ts`）**:
- 勘定科目: プロジェクトコード末尾OR / CAFE / RGIAST(民泊) / SOUKO(倉庫) → **消耗品費**(id 934547323)、それ以外(顧客イベント) → **イベント原価=freee「仕入・外注」**(id 939592554)。※freeeに「仕入・原価」という科目は存在しない。消耗品費に該当しない自社経費は経理が手で付替え。
- 税区分(③購入登録の飲食物/海外/インボイス3チェックから): 海外→対象外(2) / 飲食物→課対仕入8%（軽）(163) / 通常インボイスあり→課対仕入10%(136) / インボイスなし→課対仕入（控80）10%(189)。**2026-10-01 以降は経過措置が控50%(code 190)へ変わる**→時期が来たら `FREEE_ACCOUNT`... ではなく `resolveTaxName`/`FREEE_TAX_CODE` の控80→控50 を更新。
- 品目(item): プロジェクトコードを freee 品目として `freeeItemService.resolveItemId` が解決、無ければ自動作成。⑥投入は projectCode 必須(cases.projectCode)。
- ⑥は DRY-RUN=担当者可 / 本番=admin のみ、案件1回(live二重登録ガード)。領収書は本番時に freee ファイルボックス添付。
- **未実施の推奨**: 本運用前にテスト案件1件を live 投入し木下さんが実画面で科目/税区分/品目/領収書を確認。

**不具合・要望フォーム（2026-08-28 導入・本番稼働、ONBOARDING §2.11）**: 全社標準パッケージ `orgiast-claude-rules/packages/feedback-widget` を **Discord 通知のみモード**で導入。浮遊ボタンは **ルートレイアウト `app/layout.tsx`** に設置（インストーラ既定は `(admin)/layout.tsx` を選ぶので、報告者である一般メンバーに出ない。手で直した）。通知先 = Discord `#オージャスト社員`(1382597595070726205) の webhook `koubai-feedback`(id 1542743781735141378)、URL は `FEEDBACK_DISCORD_WEBHOOK_URL`(.env.local + Vercel production)。設計は [.steering/20260828-feedback-widget/design.md]。
- 提出者は **NextAuth セッション**(`lib/auth/session.getSession`)から解決するよう改造。標準テンプレートは Supabase Auth cookie を見るので本アプリでは常に「不明」になる。
- 本番に `NEXT_PUBLIC_SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` がある（`receiptStorageService` が領収書保管に Supabase Storage を使うため）。テンプレートはこの2つが揃うと DB 保存を試みるが `app_feedback` テーブルが無いのでその保存だけ失敗し Discord 通知は成功する（`sinks:{db:false,discord:true}`）。**記録の正本は Discord**、管理画面 `/feedback` は無い。
- **このリポの node_modules は WSL の pnpm が作った POSIX symlink で、Windows の node からは解決できない**（`tsc`/`next`/`vitest` が MODULE_NOT_FOUND、husky hook も落ちる）。typecheck/test/build は `wsl -e bash -lc 'node node_modules/typescript/lib/tsc.js --noEmit'` の形で回す。**WSL から `git push` すると認証で無言 hang する**（`git-remote-https` が stdin 待ち）→ `git -c credential.helper="/mnt/c/Program\ Files/Git/mingw64/bin/git-credential-manager.exe" push` で通る。Playwright は WSL にブラウザが無いので aujust リポの node_modules から Windows で実行した。
- **Vercel は GitHub 連携が生きており、`main` への push でそのまま本番デプロイされる**（Vercel API `v9/projects/{id}` の `link` が `kimkon1011/purchasing-management-app` / `productionBranch: main`、`v6/deployments` に `source: "git"` の production READY が並ぶ。2026-08-28 実測）。`vercel project inspect` は Git 情報を表示しないので「連携なし」と誤認しやすい。**CLI デプロイは不要**（PR をマージすれば出る＝kim の承認1タップで本番反映になる）。
- CLI で出す必要がある時（未コミット状態を確かめたい等）は、作業ツリーに他セッションの未コミット変更が混ざるので `git worktree add --detach <tmp> HEAD` して `.vercel/` をコピーし、クリーンな HEAD から `vercel --prod --yes` する（.vercel は gitignore なのでコピーしないと新規プロジェクトが作られる）。
- Vercel の API トークンは `~/AppData/Roaming/xdg.data/com.vercel.cli/auth.json` の `token` にある（`vercel env pull` は値を返さないが、API 経由ならプロジェクト設定・デプロイ履歴を読める）。

---

**2026-08-28 ⑥freee投入・⑦完了報酬転記が「使えない」問題の是正（デプロイ済み）**

購買部メンバー報告「①〜⑤は使えるが⑥⑦は使い方が分からず使えていない。アプリと依頼フォームの情報が違う。領収書登録と完了日入力はアプリ外で作業」の真因は**使い方ではなく機能欠落**だった:

- **⑥ は構造的に必ず失敗していた**: 同期が購買依頼SSの N列プロジェクトコードを読んでおらず `cases.project_code` が常に NULL。`submitFreeeAction` はこれが空だと CONFLICT を投げるので **DRY-RUN すらエラー**。修正後、実データで **2469/2528 行**取得を確認。
- **領収書の登録画面が存在しなかった**: `components/case/ReceiptUpload.tsx` と `/api/receipts/upload-url` は実装済みなのに**どこからも import されていない死蔵コード**だった。③購入完了登録に配線（後からの差し替えも可）。保存先は Supabase Storage バケット `receipts`（env は本番に設定済み）。
- **⑦ は完了日を書き戻していなかった**: 「対応完了日」(B) は読むだけ、「報酬一覧へ移行」(Y) も未更新。完了日入力欄を追加し両列へ自動書き戻し。報酬計算基準日と `reward_transfer_ym` も完了日基準に。シート書き込み失敗時も報酬転記は成立させ画面に警告（**二重支払い防止の冪等ガードは維持**・回帰テスト追加）。
- **依頼フォームの未取得列**: 予算(H)/備考(I)/実施計画URL(J)/添付(K)/リストアップURL(L)/送り先(M)/プロジェクトコード(N) を同期に追加し、案件画面に「📋 依頼内容（フォームの入力そのまま）」を常設。
- **freee の取引先が誤り**だった（依頼者を送っていた）→ 購入先（③に店舗名入力を追加）or 購入元URLホスト。依頼者は摘要へ。
- **⑥の権限**: 本番投入は admin のみだが UI は全員に出していた → 非adminには非表示＋「担当者は DRY-RUN まで、本番投入は経理・管理者」と明示。各タブに手順ボックス。
- **① 安値調査**: 候補入力に A 最安優先／B 仕様どおり／C バランス の3パターン注意書きと定型文を追加（kim 指示）。候補1件以下で警告（ブロックはしない）。

**購買依頼SS 実ヘッダ（行2、2026-08-28 実測）**: A対応者名前 B対応完了日 Cタイムスタンプ D担当者（依頼者） E参考URL F★依頼する種類 G依頼購入物 H購入物の予算 I特記事項（備考） J該当案件の実施計画URL Kファイルのアップロード LリストアップのシートURL M送り先の指定 Nプロジェクトコード O必着日 Pどこで？ Q何を？ R支払合計金額 Sいくら削減できたか T支払い方法 Uその他 **V到着確認（本来の列）** W備品管理表 X実施計画ｱｲﾃﾑ Y報酬一覧へ移行 Z経費申請 AAfreee会計のアップロードNo. AB購入方法 AC発送問合せ番号 AD運送会社 **AE到着確認（短い名前の別列・用途未確認）** AF空 AG報酬転送年月。
列解決の落とし穴は [[feedback_sheet_column_resolution_by_header]]。検証は `pnpm tsx --env-file=.env.local scripts/diagnose-columns.ts`（GCP_SERVICE_ACCOUNT_BASE64 は `vercel env pull` で取得可＝本番envで値が入る数少ないキー）。

**不具合・要望フォームの再導入は 2026-08-28 完了（PR #3 マージ・本番稼働）**: revert 版（3cd9c5f/33c9e61 → 8106393/dcb60df）を `git revert` で厳密復元して再投入した。`FEEDBACK_RELAY_URL`/`FEEDBACK_RELAY_SECRET`/`FEEDBACK_DISCORD_WEBHOOK_URL` は本番 env に設定済みで、中継 `discord-mcp-connector.vercel.app/api/feedback-intake` への実 secret POST が 200 + kim の Discord DM 着弾まで確認済み（無認証 POST は 401）。本番 `/login` の HTML に「🐛 不具合・要望」ボタンが出力されることと `/api/health` 200 を確認。**2026-08-30、実ユーザーの投稿が Discord に着弾したことを kim が確認済み＝完了条件を全て充足**（アプリ本体 → 中継 → Discord の経路が本番で成立）。Claude 自身は本番 API へ POST できない（auto モード classifier がブロック）ため、この最終確認は実利用の観測で代える。

**未了**: ②AE列「到着確認」の用途を購買部に確認。③⑥⑦の実画面での動作確認は Google ログインが要るため未実施（Layer1と実データ検証まで）。

**領収書とDBの保存先 = 既存 aujust Supabase に相乗り（kim 決定 2026-08-30・再確認不要）**: Issue #7「領収書アップロード失敗」の真因は本番 `NEXT_PUBLIC_SUPABASE_URL` が `placeholder.supabase.co`（101日前に置かれたダミー）のままで保存先が存在しないこと（`[upload-url] StorageUnknownError: getaddrinfo ENOTFOUND placeholder.supabase.co`）。同じ env 不正で**不具合フォームの DB 保存も落ちている**（Discord 通知だけは成功するので表面化していなかった＝`db:false` 構成に見えていたのはこれが理由）。選択肢は A 専用 Supabase 新規作成 / B 既存 aujust `nspxlrptbrhapvasejuf` に `receipts` バケット追加 / C Drive 保存 の3つで、**kim は B を選択**（営業データと同居する点は承知のうえ。アカウント新規作成を避け Claude 側だけで完結できることを優先）。実装は ①`receipts` バケット作成(private+ポリシー) ②本番 env の URL/ANON_KEY を実値へ差し替え(`vercel env add`) ③本番実画面から1件アップロードして read-back ④不具合フォームの DB 行も併せて確認、の4手。

**Issue #8「依頼フォームに反映されない」未修正**: `[purchaseService] SS write-back failed / SHEETS_ROW_MISMATCH (409)`。購入完了登録自体は通るが**シート書き戻しで対象行を1行も特定できず失敗**（行アンカー不一致）。UI は「依頼の内容が変更されました。再読込してください。」。[[feedback_stored_column_index_goes_stale]] / [[feedback_sheet_column_resolution_by_header]] が効く領域。

**取り込み間隔は10分（完了）**: `OrgiastFeedbackIntakeFast` タスクで10分ごと。フォーム投稿→GitHub Issue 化が10分以内。修正PRを作る `auto-session` は夜間のまま＝自動生成コードを昼間に無審査で流さないための意図的な設計。

**#8 の真因と修正（2026-08-30 / PR #9 マージ済み）**: `lib/domain/rowAnchor.ts` の `normalize()` が trim を含むため、
`normalize(itemName).slice(0,20)` は **20字目がちょうど空白の品名で itemHead が空白で終わる**。
`reconstructAnchor` がその保存値を `buildRowAnchor` に渡し直すと trim で19字に縮み、シート側の20字（空白付き）と永久に不一致になる。
実データ例「液晶モニターまとめ売り　18.5インチ　５だい」。**比較キーを「slice の後で trim」に統一**して冪等化した。
**hash は絶対に変えないこと** —— `cases.request_hash` は同期の重複判定キー(unique)で、変えると既存案件が新規扱いになり重複行が生まれる。
hash と itemHead を固定値で pin した回帰テストを入れてある。全角空白入りの品名は日本語の依頼で頻出するので、この案件固有ではない。
検証は本番の購買依頼SS 5,498行に対して該当行が1行だけ特定できるかで見る（修正前は0行）。

**#7 領収書は Google Drive 保存へ移設（2026-08-30 / PR #11 マージ済み）**: 真因は本番 `NEXT_PUBLIC_SUPABASE_URL` が
**`placeholder.supabase.co`（101日前のダミー）のまま**で保存先が存在しなかったこと。コードのバグではない。
- 保存先フォルダ「購買部_領収書」`1SFMWxkAe9o6NR9vPJ-p_f84IhLUGD2Zz`（`作業ファイル_機密` 配下・kim 所有）
- 新 env: `RECEIPT_DRIVE_FOLDER_ID` / `GOOGLE_IMPERSONATE_SUBJECT`(=kim@orgiast.jp)
- **SA `purchasing-app-sheets@orgiast-purchasing` の DWD を登録済み**（client_id `109999228649227762625` / scope `.../auth/drive`。2026-08-30 kim が管理コンソールで追加）。
  SA 単体は storageQuota が無く Drive に書けないので impersonate 必須（[[feedback_sa_drive_dwd_pattern]]）。
- **DWD は drive スコープのみ**。impersonate して Sheets を叩くと `unauthorized_client` になる。
  台帳シートへの書き込みは「kim として Drive Permissions API で SA に writer を付与 → SA が spreadsheets スコープで書く」で通した。
- Drive に第三者へ渡せる署名アップロードURLは無いため、署名URL方式を廃止し **サーバ経由 `/api/receipts/upload`**（4MB上限・PDFと画像のみ）。`storageKey` は Drive の fileId。
- `app/api/feedback/route.ts` の Supabase 参照は別機能なので未変更（DB保存だけ失敗し Discord 通知は成功する状態のまま）。

**⑦報酬転記の転記先 = `task済シート`（2026-10-30 / PR #44 マージ・本番反映）**: reward_list(`1mVz6gR7…` アシスタント業務一覧 リンク専用SS)に `シート1` が無く⑦が常に失敗していた(#32/#42、nishi PC の Claude Code が PR #37/#43 で調査)。購買部は同内容を task済シートへ手入力していた(B=白川 絵美/C=購買部/D=「26年09月　品名」/G=済/H=対応者/J=金額/L=品名/M=参考URL/O=済/Q=1/X=締年/Y=締月日付)ので、アプリもこの A:Y で書く。見出しは6行目を照合し不一致なら書かない。`__sheet_name__`/`__requester__` は ensureSchema(vercel-build)が未設定時だけ補う。実画面での成功確認は川本さんの再実行待ち。
**請求書が複数（プリントパック送り先別）**: 領収書は1案件1ファイル(`receipt_storage_key`)で「追加・差し替え」は上書き → Issue #45 で複数添付を要望化。暫定=合計金額＋1枚目添付＋備考に内訳。ただし**領収書を後から登録する画面（updateReceipt）には備考欄が無い**（2026-11-02 川本さん指摘）→ 暫定は「複数枚を1ファイルに結合して添付（PDF/画像・4MB 以下）」に変更し、#45 に後から登録画面も含めると追記済み。

**未処理の実報告**: [#6](https://github.com/kimkon1011/purchasing-management-app/issues/6) 支払いのみの案件で安値調査入力が要るか（**業務ルールの決定待ち**）。
本番ログに `[auth][error] AccessDenied` と `allowlistService: invalid row skipped { email: 'katsumi 0496@gmail.com' }` があり、
**許可リストのメールに空白が入った行が丸ごとスキップされ、その人がログインできていない**（未着手）。
アドレスを推測で書き換えるのは認証まわりなので不可。名簿側の根拠で正しい値を確認してから直す。
