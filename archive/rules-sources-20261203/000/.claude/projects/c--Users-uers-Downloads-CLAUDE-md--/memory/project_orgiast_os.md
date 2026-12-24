---
name: project-orgiast-os
description: オージャスト全業務統合アプリ「業務OS」。拡張路線確定（aujust-sales-automation を育てる、新アプリは作らない）。設計書Artifact URL と Phase 構成
metadata: 
  node_type: memory
  type: project
  originSessionId: e3c18d2e-c647-4fd0-8898-cd78baff0abd
---

# オージャスト業務OS（全業務統合アプリ）

2026-07-09 設計確定。kim 依頼「実施計画+見積を1アプリに統合、営業自動化/ブース制作/案件一覧/年間予算/freee と全連携」→セッション中に「すべての業務を1つのアプリで」に拡大。

**設計書（Artifact）**: https://claude.ai/code/artifact/8aa32be3-fce1-4e94-80a1-694165f63c7d

## 確定した設計判断（3路線コンペ×審査3名×レッドチーム2班の結論）

- **拡張路線で全員一致**: 新アプリを作らず [[project-aujust-sales-automation]] を「業務OS」にリブランド拡張。見積+実施計画のAI生成→Driveテンプレ複製→案件一覧行追加は `event-doc-generator.ts` / `event-master-sheet.ts` / `actions/event-doc.ts` に本番稼働済み（イベント専用ガード付き）。ガード撤廃+DB正化が主作業。
- **PKはUUID、案件コード(YYMMDD+顧客略称)は業務キー**。揺れ/リネームは `deal_code_aliases` で吸収。UNIQUE制約は既存データ監査後に有効化。登録は絶対ブロックしない。
- **Sheets移行6原則**: ①同期は原則片方向（双方向は案件一覧のみ、隠しUUID列+楽観ロック+originマーカーでecho除外）②警告より物理封鎖（アプリ正のSheetはprotect+バナー、見積金額セルは初日protect）③消さない（上書き前スナップショット、conflictキュー、最終書き込み勝ち禁止）④金銭系（検収/報酬/支払済）は二重台帳禁止・報酬は2給与サイクルのパラレルラン+現場が損しない保証⑤差分件数を日次TOP3に表示・差分ゼロN週がPhase完了条件・system_of_record を案件単位に宣言・併走最長8週⑥衝突通知は本人Discord DM。
- **freee はAPI直結しない**（refresh_tokenローテで崩壊した前例=[[project-orgiast-100oku]]）。Drive仕訳CSV(1c3XZMdq…)を会計期間単位の洗い替え取込+構造バリデーション+月次reconciliation+鮮度SLA48h。案件突合は請求コード×aliasテーブル、不能行は未割当キュー→手動紐付けが辞書学習。
- **クライアントポータルはopt-in**。提出フォーマットの構造化4タブ（修正要望/確認事項/制作物一覧/席次表）のみトークンURL化、台本等はSheets/Docs残置でハブからリンク。

## Phase 構成（完了条件に「旧経路の物理廃止」を必ず含める）

- **0a 負債返済（単独リリース・新機能ゼロ）**: PR#3 で main=prod 化。cron棚卸し+ロールバック手順+2週間スキーマ凍結。機能追加と絶対に混ぜない（レッドチームCRITICAL）。実施タイミングはkim確認待ち。
- **0b 案件360°ハブ+名寄せ（読み取り専用・即効価値）**: 案件ごとにURL集約表示+aliasリゾルバ+既存データ監査
- **1 見積+実施計画DB化（発端要求）**: estimates/estimate_items/price_master/plans/plan_tasks/task_templates/business_units 新設、ガード撤廃、全事業でアプリ生成→Sheets併吐き
- **2 タスク・検収・報酬スマホ化** / **3 freee損益** / **4 ポータル+Reブース・学会進捗表統合+改善ループ** / **5 引き算完遂**

## 確定仕様（2026-07-09 kim回答）

- **消費税 = 税別10% 確定**
- **見積承認 = 粗利率30%未満は kim 承認 確定**
- **Phase 0a（main/prod統合リリース）= 2026-07-10 23:30 実施に前倒し（kim指示: 夜11時半なら社員が触っていない・土曜は非稼働）**。当夜セッションの one-shot cron で自動発火予約済み（セッション死亡時は手動トリガー）。手順書は repo の `docs/phase0a-release-plan.md`（ブランチ os/phase0b-hub）。新機能ゼロ・/deploy-verify 2段検証・失敗時 cost-opt-haiku(7aa61ba) 即再デプロイでロールバック。
- **事前準備完了（07-10昼）**: PR #3 が CONFLICTING だったため（mainにPRONI系CIコミット3件が直接入っていた: 一律PRONI_MAX_PAGES=3）、専用worktree `Downloads/CLAUDE.md配布/aujust-phase0a-merge`（ブランチ phase0a/merge-main = cost-opt-haiku 7aa61ba + main取込マージ）でコンフリクト解消済み。**採用 = タブ別上限（PRONI_LOST_MAX_PAGES=8、一律3ページは当選タブ取りこぼしのため廃止）**。マージ差分はworkflow yml 1ファイルのみ・TSコード無傷。**リリースPRは #5（phase0a/merge-main→main）に置換**（PR #3はマージ後クローズ）。cost-opt-haiku への直push は classifier 拒否のため、main統合後に整合させる。

## 未確定仕様（仮置きで実装可）

案件コード正式規則（alias方式で吸収中）／クライアントポータル opt-in 方針（仮: 新規案件から opt-in）

## Phase 0b 実装状況（2026-07-09）

- ブランチ `os/phase0b-hub` に9コミット、**origin へ push 済み**（デプロイ・migration適用は未実施）。3レンズレビュー→修正8件適用済み（migration冪等化/DealRow optional化/半角長音ｰ正規化/日付範囲チェック/searchParams配列ガード/safeHttpUrl等）。verify 31/31 pass、typecheck/build 0エラー。**cost-opt-haiku へのマージは Phase 0a（7/12日曜・新機能ゼロリリース）完了後**（PR#3 に新機能を混ぜないため）。
- 成果物: `supabase/migrations/0033_os_phase0b_deal_codes.sql`（未適用）/ `src/lib/deal-code.ts`（検証24/24 pass）/ `scripts/audit-deal-codes.ts` / `src/app/(dashboard)/os-hub/page.tsx`（0033未適用のprodスキーマでも壊れない防御実装）/ `docs/phase0a-release-plan.md`
- **既存データ監査の実測**（案件一覧1415行）: コード重複111種346行（`#REF!`×44、`240208NXA`×19）、フォーマット逸脱99行、略称揺れ19社（オージャスト=SOUKO/ORGIAST/CAFE/SHOKYAKU等、CYLは5社で使い回し疑い）、空欄の受注案件0。→ UNIQUE制約を先に張らないalias方式の設計判断が実データで正当化された。実サフィックス慣行は `_2` 形式（150行超）のため parseDealCode は `-N`/`_N` 両受容。
- **運用の罠**: aujust-sales-automation リポジトリは他セッションが並行してブランチ切替することがある（実際に作業消失が発生）。**このリポジトリでのブランチ作業は git worktree 隔離が必須**。Phase 0b worktree: `Downloads/CLAUDE.md配布/aujust-os-phase0b-worktree`（node_modulesはジャンクション、.env.local/.gcpコピー済み。不要になったら `git worktree remove`）。

## Phase 1 基盤実装状況（2026-07-09 kim「すすめて」承認で着手）

- 同ブランチ `os/phase0b-hub` に4コミット追加（4c65a1e スキーマ7テーブル+0034未適用 / 5a0d503 取込スクリプトdry-run / 19959b8 生成ロジック全事業対応+DB永続化 / b7d4907 見積・実施計画UI）。typecheck/build 0エラー。**未push**。
- 0034未適用の本番で挙動不変になる防御実装（business_unitsクエリ失敗→旧イベントガードにfallback、store層は42P01をconsole.error+null）。
- 取込dry-run実測: task_templates 651件（イベント223/動画182/WEB123/DTP123、締切offsetは相対式のため全null、報酬列は非存在）/ price_master 1750件（gid=1672983246「製作物価格表」は索引で、実体は「制作物価格表テンプレート」`18Z6KHg…` の23タブ。10リンクは別構造でスキップ）。
- **レビュー完了（2026-07-09 18時台）**: 4レンズ+敵対的検証で確定所見3件（全てmedium）→修正済み・push済み（ブランチ計16コミット、`c6c6e4f` まで）。①version採番23505リトライ+孤児plan防止（`insertWithVersionRetry` 純関数化、verify 5/5 pass）②価格マスタ取込denylist+新旧タブの旧側approved=false（1750→1656件、true 1327/false 329、skip 14タブ。**--apply前にpreviewの人間レビュー必須**）③0034に `guard_estimate_approval_columns` BEFORE UPDATEトリガー（approved_by/approved_at/status→approvedはadminのみ。needs_kim_approvalは一般社員の明細編集で再計算される正当経路のため非ガード）。
- 価格マスタの新旧タブ正否（「新）映像制作」vs「新）映像制作（２０２０年１０月～）」等）は--apply前にkimがpreview確認して裁定する運用。「新）映像制作」無印を要確認扱いにする案をkimに提示済み（2026-07-10、回答待ち。NGなら一言訂正）。
- **承認フロー+Sheets保護 実装済み（2026-07-10、ブランチ計20コミット）**: estimate-approval.ts（申請/差し戻し/admin承認、DM通知に税抜税込+粗利率）、EVENT_SHEET_FOOTER=既定ON（見積Sheetに「_発行情報」タブで発行ID=dealId8-vN-hash8）、EVENT_SHEET_PROTECT=既定OFF（管理画面タブ全体protect、テンプレ実機確認後に有効化）。レビューで承認統制の穴3件を検出→修正済み: ①**見積ステートマシン**（draft=編集可/submitted=ロック+差し戻し可/approved・won=DB triggerで凍結。純ロジック=src/lib/os/estimate-status.ts、検証スクリプト全PASS）②**0035 migration**: profiles.role の自己昇格を BEFORE UPDATE trigger で封鎖（0001 の self update RLS が列制限なしで、財務承認の根拠列が誰でも書けた既存穴）+ estimate_items の承認後凍結trigger。**0035も未適用**（0033/0034と一緒に適用する）。

## Phase 0a 実施結果（2026-07-11 朝実行・完了）

- one-shot cron は23:30に発火せず**07-11 07:35頃に発火**（セッションビジー時は繰延される挙動）。土曜非稼働日のため窓として問題なし。
- **PR #5 マージ成功 → main=cost-opt-haiku 差分ゼロ達成**。直前に cost-opt-haiku が4コミット進んでいたため取り込み直してからマージ（手順書②が機能）。PR #3 は head 包含で GitHub が自動マージ済み扱い。
- prod は main 内容で再デプロイ済み。ロールバック先=`ei4li9kin`。**Vercel Production Branch の main 切替だけ未了**（トークンが .env.local に無くAPI不可。Web UI 1クリックの残作業。当面CLIデプロイ継続で実害なし）。
- 検証: ページ描画✓ / PRONI=新コード(タブ別上限)で success / Cron Polling success。
- **リリース検証中に既存障害2件を発見して解決**:
  1. 毎時 Sheets Sync が07-09 20時から36時間全滅 — 原因①行単位 values.update ×数百行が書き込みクォータ衝突（PR #6 で batchUpdate 100レンジ+429バックオフ化）②nightly import が付ける `deal-info/案件一覧!N` 形式 sheet_row_id の731行を営業進捗シートのタブ名として書き込もうとして毎時失敗しクォータ浪費（PR #8 で '/'入りrow-idを完全スキップ）。**修正後: dirty 269行全push成功・8分完走・failedゼロ**。
  2. Nightly data sync が07-05から毎晩30分timeout（deal-info取込単体~20分+顧客DB4236行）— PR #7 で timeout 60分に暫定緩和 → **49分で1週間ぶり完走（success、verify-sheet-vs-db含む）**。**恒久対策TODO: import系のper-row upsertのbatch化**。
- 完了通知は kim へ Discord DM 送信済み（07-11朝）。次アクション=「Phase 1すすめて」で docs/phase1-release-plan.md に従い os/phase0b-hub マージ→0033-0035適用→マスタ取込→リリース。
- workflow一時停止は classifier 拒否→リスク評価の上スキップ（窓内発火なし、統合後は新コードで走るのが本来の狙い）。
- GHAジョブのtimeoutは conclusion=cancelled と表示される（failureではない）。運用診断時に注意。

## Phase 1 本番リリース完了（2026-07-11、kim「Phase 1すすめて」+ 本番DB反映を明示承認）

- **os/phase0b-hub → main（PR #9）マージ済み**。main に hotfix 3本を取込んでからマージ（衝突は .gitignore と deals/[id]/page.tsx のみ、解消済み）。typecheck/build 0。
- **migration 0033→0034→0035 を prod (nspxlrptbrhapvasejuf) 適用完了**（1本ずつスモーク: deal_code列/aliasテーブル / business_units 8件enabled=1(イベントのみ=現行挙動保存)+6テーブル / トリガー3系統 guard_profiles_role・guard_estimate_items_frozen・guard_plan_tasks_money + plan_tasks.accepted_at）。apply-mig-0033/0034/0035.ts をコミット済み。
- **マスタ取込 --apply 完了**: task_templates 651件 / price_master 1656件（DB実測 approved=true 1254 / false 402、preview一致）。新旧ペア（社内イベント旧329・映像制作旧73）は approved=false で隔離済み、kim裁定は取込後でも可。
- **手順=コード先行→migration後追い**（防御実装で中間状態安全）。ロールバックは §2.3 どおり「アプリを前版Promoteするだけ、スキーマは残す」。
- **検証**: 全ルート(dashboard/deals/customers/inbox/os-hub/my-tasks/rewards)がmigration適用後も307(500なし)。Layer1=見積書込経路を実DB検証（items/tasks挿入・税10%・粗利25%→needs_kim_approval=true・0035許可パス、テスト行削除済）。**Layer2の認証済みブラウザ実描画＋承認フロー1周はマジックリンクログインが要るため未自動化**（次回kimログイン時か Playwright セッションで実施）。
- **凍結前倒し**: Phase 0a の14日スキーマ凍結を kim 指示で当日解除。migration全追加系のため技術リスク低と判断して実施。
- **残**: Vercel Production Branch の main 切替（Web UI 1クリック・トークンが.env.localに無くAPI不可）。Layer2認証描画検証。

## Phase 2 先行実装（2026-07-10、ブランチ計26コミット・push済）

- タスク進捗操作+検収フロー（誰でも進捗更新→済&&未検収=検収待ち→admin検収(accepted_at記録)→支払済。/my-tasks=email↔staff_members照合の自分タスク、/rewards=accepted_atのJST月で担当者別報酬集計）。docs/phase1-release-plan.md（Phase 0a後のリリース手順書）も同梱。
- 金銭系レビュー確定4件修正済み: ①plan再生成の報酬二重計上→savePlanで旧版superseded化+検収時に別plan同一item検収済を拒否（**旧版で稼いだ報酬は集計に残す**設計）②再検収でaccepted_at月移動→二重ガード③plan_tasks金銭4列(accepted/accepted_at/paid/reward_amount)のDB trigger（guard_plan_tasks_money、reward_amount付きINSERTはテンプレ複製の正当経路なので許可）④rewards集計のサイレント切り捨て→**supabase config max_rows=1000が実効上限**（.limitでは超えられない）、.range()ページング+count突合+不一致時は合計非表示バナー。
- 価格マスタ: 「新）映像制作」無印73行も approved=false 化（合計 true 1254 / false 402）。

## API追記エコー重複バグ（2026-07-11、根本原因修正デプロイ済み・クリーンアップ承認待ち）

- **症状**: ダッシュボードに同一顧客が2つ（例 kim報告「SCYLOG株式会社様」＝「SCYLOG株式会社様」と「SCYLOG株式会社様 ワークショップイベント」）。
- **根本原因**: `src/lib/sheets-sync.ts` の営業進捗シート「API追記」タブ往復エコー。push が sheet_row_id 無し deal を API追記 に追記（会社名列=`companyAndTitle`＝会社名+案件名連結）→ pull の `shouldSyncTab` が API追記 を除外せず読み戻し、`splitCompanyTitle`（括弧付き `（X様）` しか分離不可）がスペース区切りを分離できず company_name に丸ごと格納→実在顧客と不一致のエコー顧客(sheet_row_id=`API追記!N`)+エコー案件を毎サイクル生成。**systemic: エコー顧客99件/エコー案件106件**（受電問合せ系も多数）。
- **修正（PR #10 マージ・本番デプロイ済み=新エコー停止）**: shouldSyncTab で `APP_OUTPUT_TAB="API追記"` を必ず除外 + append 後に sheet_row_id を書き戻して再append増殖も停止。
- **既存汚染クリーンアップ**: `scripts/dedup-api-echo-customers.ts`（既定dry-run/--apply）。dry-run実測: 顧客マージ93・needs_review6(canonical不明)・deal統合82・付替11・顧客削除93。データ保全（子テーブル付替え・電話補完）・曖昧はneeds_review。**--apply は kim 承認待ち**（93顧客の本番mutation）。SCYLOG検証済（echo 9915a066→canonical 1d57f366吉池、echo案件a01da2ac→実案件b369dc91統合）。
- 教訓: normalizeDealTitle は会社名プレフィックスを剥がさない→エコー案件title突合時は自前で剥がす必要。
- **クリーンアップ --apply 完了（2026-07-11、kim名指し承認後）**: SCYLOG(1件)＋残り92件＝計93エコー顧客マージ・81案件統合・エラー0。`--match=<部分文字列>` フラグで段階適用可能。needs_review 6件(canonical不明)は未処理で残す。分類器メモ: 「両方OK/すすめて」では本番大量削除を通さない→**対象を名指しした承認文（例「Supabaseの本番DBで、API追記由来のエコー顧客N件を削除し…」）が必要**。単一(--match=SCYLOG)は非mass扱いで通った。

## 既存Sheets見積/実施計画のDB backfill（2026-07-11、kim名指し承認後・全件適用中）

- ブランチ os/backfill-estimates-plans。`scripts/backfill-estimates-plans.ts`＋`src/lib/os/backfill-parse.ts`。対象=見積SS1445/実施計画SS1445（非SS数件はskip）。既存estimates/plans有りはskip（冪等）。空テンプレは「明細0件」で理由付きfail(skip)。
- **重要: 見積/実施計画Sheetはkim所有でSA直/readonly-DwDは読めない**（`unauthorized_client`）。**event-master-sheet と同じ drive+spreadsheets フルscope の DwD impersonate(subject=kim@orgiast.jp) で読む**必要（`getDwdSheetsClient`）。`BACKFILL_USE_SA=1` でSA直フォールバック。
- 見積構造: 全て1マスターのコピー、明細タブ=`管理画面(正式)`（A カテゴリ/B 項目/C 内容/E 単価(売価)/F 数量/G 単位/L 項目小計/O 原価単価/Q 原価計/V 発注先）、請求対象=L非0行のみ。実施計画=`task`タブ（ヘッダR5・タスクR6〜、A ｶﾃｺﾞﾘ/D 項目/E 締切/G 進捗/H 分担/J 金額/K マニュアルURL/L 検収）。24MB超シートはDriveエクスポート10MB制限に当たるためSheets API values.get 直読み。
- 5件apply検証済（est2/plan4 ins、空テンプレは理由付きskip）→**全件 --apply をバックグラウンド実行中**（約1.5〜2h、plan_tasks約29万行、60read/min律速）。`--limit=N`で段階適用可。

## 教訓: 複数エージェントの並行ブランチ作業は各自 isolation:"worktree" 必須

aujust-sales-automation リポで**3エージェントを同一worktreeに同時投入→git checkout -b の奪い合いで作業消失**（[[feedback-vscode-hidden-session-restore]] 系と別の、worktree共有起因）。1エージェントは自力退避できたが危険。**複数の branch 作成エージェントを並行させる時は Agent tool の `isolation:"worktree"` を必ず付ける**（各自専用worktree）。単一worktreeでの逐次なら可。既存メモリ「このリポのブランチ作業は worktree 隔離必須」を並行時にも徹底。

## Phase 3 freee案件別損益（2026-07-12、コードデプロイ済・DB有効化はkim承認待ち）

- PR #13 マージ・デプロイ済み: migration 0036（**未適用**: freee_import_batches/freee_journal_lines、RLS=read auth/write admin、deal削除でも仕訳保全set null）、`scripts/import-freee-journal.ts`（SA直→DwDフォールバック、CP932/ヘッダ無位置指定、借貸バランス検証、会計期間洗い替え、鮮度48h警告）、`src/lib/os/deal-pl.ts`+DealPlSection（案件詳細「損益」タブ、0036未適用は防御非表示）。
- **deals.deal_code backfill 1284件適用済み**（PR #12、案件一覧I列→null埋めのみ・逸脱124/コード無135スキップ。`scripts/backfill-deal-codes.ts`）。これが freee 突合の前提（適用前は突合0だった）。
- dry-run実測: CSV7263行・検証全パス（借貸差0）・請求コード208種中**168種突合**・仕訳1482行が案件紐付き。未突合40コードはエイリアス候補。
- **本番有効化完了（2026-07-12、kim名指し承認後）**: 0036適用（PR #15にapplyスクリプト）→ freee取込 --apply 成功（period 2025-10-01〜2026-07-04 を7263行洗い替え、突合1482行）。**案件別損益が本番で稼働**（TOP5実測: 251031NXA 辰野¥13.1M等）。取込は現状手動実行（次: GHA深夜cron化+鮮度Discord警告が未実装のTODO）。freee CSVはDwD(kim)でしか読めない。
- **見積/実施計画 backfill 全件完了（2026-07-12）**: estimates 1065件(明細24,480行) / plans 1275件(plan_tasks **443,594行**、マニュアルURL付き420,956)。fail=見積380/plan170は空テンプレ・非標準構造（理由付きでplan.jsonに記録）。既存案件の見積/実施計画が案件詳細の「見積(DB)」「実施計画(DB)」に表示される状態。**注意: plan_tasksが44万行規模**になったため、/rewards のページング集計・os-hubのバッジクエリの負荷は今後監視（Supabase無料枠の行数閾値も設計書リスク⑩参照）。

## tl;dv議事録の案件マッチング強化 + タイムライン引用元表記（2026-07-12、本番稼働）

- kim報告「Trip.com案件に議事録が出ない」の真因: tl;dv transcript(31749字)は取得済みだったが、同名2重登録顧客の**プレースホルダ案件「…アプローチリスト」に誤紐付け**。現行 `matchDeal()`(sync-tldv route)の欠陥3点=①会議タイトルの案件コード未使用②同名重複顧客の誤customer掴み③deal選択がupdated_at順のみでプレースホルダ優先。
- 修正（PR #16マージ・デプロイ済）: `src/lib/tldv-match.ts` に共通化。優先順=①タイトル内案件コード(parse/resolveDealByCode・alias込)②顧客名一致で「アプローチリスト後回し・受注/進行中優先・新しい順」。`/api/cron/sync-tldv/route.ts` を本関数に置換済み＝**夜間cron(02:30、main稼働)で今後のtl;dvは自動的に強化ロジックで紐付く**。顧客名/コードがタイトルに無い社内会議(86件)は誤爆回避で意図的に未紐付け。
- 議事録の描画は channel_messages 直（`fetchDealTimeline` が channel_messages(deal_id) + deal_activities 統合）。promoted_activity_id 昇格は未使用＝**deal_id 付け替えだけで案件ページに議事録が出る**。
- 再紐付け --apply 済み: tldv_api 107件中15件を正しい案件へ（Trip.com msg a6afb30e → 受注deal 3201adbd）。
- **引用元表記**（`src/lib/activity-source.ts`・新カラムなし・既存データから導出）: タイムライン各項目に淡色ピル 📧Gmail/📝議事録/🎙️tl;dv/📞受電/📤送信/📨受信/🔄同期/✍️手入力 + 日付。kim要望「メモの引用元表記」。

## 引用元バッジのリンク化（2026-07-12、PR #24 マージ・デプロイ済）

- kim要望「アイコンに元データへのアクセスリンク」。`SourceBadge` に `href?` 追加（`src/lib/activity-source.ts`）。Gmail→`mail.google.com/#all/<gmail_thread_id|message_id>`、tl;dv→`tldv.io/app/meetings/<id>/`（channel_messages.external_message_id=`tldv:{meetingId}` から）、実Gmailメッセージ→external_thread_id、シート同期→structured_extract.source がURLの時のみ。深リンク無いチャネル(LINE/Chatwork等)・手入力は非リンク（憶測URL禁止）。UI: hrefありは a[target=_blank rel=noreferrer]。新カラム/migrationなし。

## 引用元リンクの修正（2026-07-14、PR #33 デプロイ済）

- kim報告「Gmailがリンクされない/シート同期を調べて」。調査確定: **deal_activities の gmail_message_id/thread_id は全171件null**（Gmail実データは channel_messages 側=gmail 5272件・external_thread_id 98%充足）。Trip.comで見えた非リンク📧は **tl;dvメール行**（channel=gmail・transcript_source=tldv_api・external_thread_id無）。シート同期の**行ごと元URLはDB未保存**（structured_extract.source は "gmail"/"i-chord" ラベルのみ、URLでない）。
- 修正: ①tl;dv行は誤解を招く📧を出さず 🎙️tl;dv(会議リンク)のみ ②実Gmailは `external_thread_id ?? external_message_id` でリンク（thread欠落~2%救済）③シート同期系(memo/minutes/source-label)は行URL無いので `deal.sheet_row_id`("deal-info/案件一覧!N")→`masterSheetRowHref`で案件一覧マスター該当行(range=A<N>)へリンク。**sheet_row_id 無い案件(例Trip.com)は非リンク=捏造しない**。
- 教訓: バッジ href が出ない時はまず**実データの充足率**を疑う（コードは正しくてもソース列がnullのことがある）。deal_activities は Gmail id を持たない設計＝Gmail導線は channel_messages 経由。

## ダッシュボードKPI過大表示の是正（2026-07-14、PR #41 デプロイ済）

- kim報告「売上6億/粗利2億は絶対いってない」。原因: ダッシュボードが `deals.sales_amount`/`profit_amount`（**案件一覧のHR報酬計算用プレースホルダ列**）を単純合計し、①除外会社②成功報酬/合算パススルー行まで含めていた。
- **最大の水増し=成功報酬/合算パススルー**（ネクサス「学会合算請求成功報酬」¥173M筆頭、成功報酬/合算系で計¥250M級）。学会費の代行請求で自社売上でない。**前金/残金は正しい分割**（前金+残金=契約額）で二重計上ではない＝残す。
- 実数（年間予算管理シート第21期 1GT2qlwC…, tab nenkan R9「今期売上」）: **売上¥194M・目標¥200M・達成~97%**、粗利~¥86-91M・ネクサス外粗利¥15M、販管費差引後は**累積▲¥48.7M＝実は赤字**。
- 修正: 売上を**受注ベースのまま** ①除外会社(excluded_companies: その他/オージャスト/ネクサス)②deal_titleに「成功報酬」「合算」を含む行 を除外。**¥620M/310% → ¥304M/152%**。予算¥194M(納品ベース)との+¥110M差は受注時計上のtiming(2月大型受注¥104M)で照合説明可(`scripts/kpi-reconcile.ts`)。共通ロジックは `src/lib/kpi.ts` `fetchWonBaseDeals`（**customers重複でjoin fan-outし¥620M→¥923M増殖する罠→join回避**）。
- **粗利KPIは保留表示**「集計調整中」に。profit_amount は負値69件・合計▲¥202M=破綻列で信頼不可。正規の粗利は freee実績(deal-pl.ts の classifyFreeeAccount)or 見積(売価-原価)を予算シートの会計区分に合わせて別途構築が必要（freee側は学会合算パススルーで売上原価両建て→粗利¥10Mと過小、要按分）。**未完follow-up**: /kpi /wins も同じ profit_amount 由来なので同扱いに揃える。
- 教訓: **売上/利益KPIは案件一覧の売上/利益列を使わない**（HRプレースホルダ）。受注ベースは受注時計上で納品/freeeより構造的に高く出る＝目標の分母も基準を合わせる要検討。データが並行取込で変動中は集計スナップショットが揺れる。

## 案件詳細の金額¥36M誤表示の是正（2026-07-14、PR #42 デプロイ済）

- kim報告「実¥200万の東邦WEB運営案件が¥3600万表示」。原因: 案件詳細「数字」セクションが `deal.sales_amount`(案件一覧HRプレースホルダ列)を表示。当該deal(799f4bcb)は sales_amount=¥36,133,357 だが**見積(DB)明細合計¥2,274,037が正**(backfill正常: 運用¥15万×12ヶ月+管理費15%等)。**同名「WEB運営…2025年12月」が3件重複**し1件だけ¥36M placeholder(他2件¥338,931)。
- 修正: 「数字」セクションを**見積(DB)明細合計ベース**に(見積/原価/粗利/粗利率)。見積無い時のみ placeholder を「参考」表示。→ 全社的教訓の再確認: **画面のどこでも sales_amount/profit_amount(案件一覧HR列)を金額として出さない。見積(DB)明細 or freee を使う**。
- 未処理: 同名重複deal(3件)のdedup、/kpi・/wins の粗利、正しい粗利KPIの再構築 は follow-up。
- worktree build 検証の注意: 共有 node_modules ジャンクションだと依存欠落でbuild失敗する→ isolated worktree は `pnpm install --frozen-lockfile --prefer-offline`(共有ストアで速い) してから build。

## ⚠ 並行セッション衝突の注意（2026-07-12 実害化）

- **aujust-sales-automation リポは複数セッションが同時に触っている**。実害: ①`scripts/apply-mig-0036.ts` を別セッションが「deals archive列」用に上書き（私のfreee用と別物）②**migration 0036 が2ファイル並存**: `0036_deal_archive_audit.sql`(別セッション/fix archive-guard) と `0036_os_freee_journal.sql`(私/Phase3)。両方 if-not-exists＋明示apply-scriptで**本番は無害**だが番号衝突。後日フリー分を0037へ改番推奨。③`git checkout --detach origin/main` を共有worktree(aujust-phase0a-merge)で実行すると別セッションの未コミット変更を消す恐れ。
- **対策**: 自分のデプロイ/スクリプト実行も専用worktreeか、Agentの `isolation:"worktree"` を使う。共有worktreeで `git checkout`/`reset` しない。PR番号・migration番号は取得直前に `gh pr list` / `ls migrations` で最新を確認してから採番。

## 関連

[[project-aujust-sales-automation]]（母体。デプロイ事情・PRONI注意点は必読）/ [[project-booth-production-app]] [[project-booth-master-integration]]（Phase4で統合対象のGAS群）/ [[project-4sha-smartphone-keiei-os]]（上位ビジョン、本アプリはその「オージャスト実働層」）/ [[project-construction-manual-app]]（施工手順書は連携部品として温存）

## 索引の要約
- Sheets移行6原則、Phase 0a-5
