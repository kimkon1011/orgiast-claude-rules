---
name: project_aujust_estimate_amount_source
description: aujust営業アプリ 売上/粗利の一次ソース=各案件の見積sheet「管理画面(正式)」。案件一覧マスタは誤値
metadata: 
  node_type: memory
  type: project
  originSessionId: 040d887b-fc36-43a7-961f-8cd8218258d9
  modified: 2026-08-06T05:57:49.368Z
---

**2026-08-06 追記(過大売上の根因と復旧)**: 売上過大値(例グリーンエナジー¥9,173,675)の発生源は `scripts/import-from-deal-info-sheet.ts` が案件一覧を「会社名+案件名(K列)」でグループ化しグループ内P(売上)を全合算する仕様。K列が会社名のままの行が多く、別URL=別案件まで1 dealに合算し二重計上する。正値は見積シートSUM(H2:H13)で、`estimate-amount-sync`(URL基準)が上書きするはずだが、nightly cronが `pnpm-workspace.yaml`(PR#59でgit add -A誤混入、'packages field missing or empty')でpnpm install失敗し止まっていた→過大値残存。対処: pnpm-workspace.yaml除去(PR#64)でcron復旧、sync-estimate-amounts --apply で302件を正値化(統合3/権限err0)。恒久対策候補=importerのgrouping+matchingをURL基準へ。ただし2026-08-06分析で**別URL合算グループは1103中30件のみ、かつ本当のバグ(別案件合算)と正当(前金/残金が別見積URL=同一案件)が混在**、しかも売上はestimate-sync(URL基準)で各案件正値に補正済み → **816件規模の全面refactorは重複生成リスク>便益で見送り**が結論(未実施のまま据置が妥当)。見積シートは値引き行(負のH)で合計が変動するので「現行シートのSUM」が正。分割請求(前金/残金や12ヶ月WEB運営)は monthly_schedule(migration 0058, 管理画面E納品日/H売上/J利益)でヨミ表が月次分配。URL無しblankスタブ(旧営業進捗/API追記由来)は scripts/dedup-title-stubs.ts で案件名一致統合(可逆archived_by=stub-title-dedup、2026-08-06に25件統合、残②顧客一致のみ34/③実リード465は温存)。

aujust-sales-automation の **売上・粗利の一次ソースは各案件の見積スプレッドシート「管理画面(正式)」タブ**(2026-07-31 kim確定)。旧来は案件一覧マスタ(deal-info/案件一覧)から取っていたが、行ズレで stale/誤値になる(例: Abbott「Award Dinner_前金」が¥64M表示、真値¥95万)。

**確定ルール(2026-08-01 kim、URL=案件キー・突合廃止)**: **案件 = 見積URL で一意**。売上 = 見積sheートの「管理画面（正式）※シート名変更禁止」(無ければ「管理画面(正式)」)の **H2:H13 合計**、粗利 = **J2:J13 合計**、利益率 = 粗利/売上。行単位の突合(コード/案件名照合)はしない。列: A=コード/B=クライアント名/C=案件名/H=売上/I=原価/J=利益/K=利益率。1見積sheet=1案件=1クライアント。

**同一URLに複数dealがある場合の統合**: 単一顧客レコード→1案件に統合(pickPrimaryで代表を残し他は archive、reason=見積URL重複統合)。複数顧客レコード(同一会社が英/日名で分裂 例:Abbott Co.＝アボットメディカル、24URL)→代表に合計・他は¥0化(archiveしない)＋要確認(顧客レコード統合は別途手動)。**注意**: 月次継続請求(東邦鋼業WEB運営 月次 code_1.._12 等)も「年間1案件(年額)」に統合される=月次粒度は失われる。pickPrimary: 受注>進行中>他 → base code(_N無) → 残金でない → 作成が古い。

**⚠ 旧・誤ルール**: 当初「行単位で deal_code/案件名 突合、売上=単一行H」で実装(Abbott前金=¥95万)→誤り。正しくは H2:H13合計=¥270万。scripts/sync-estimate-amounts.ts は PR #52 で URL=SUM 方式に改修済。

**実装**:
- `src/lib/sheets-sync.ts`: 既存dealの sales_amount/profit_amount/estimate_amount を案件一覧マスタで**上書きしない**ガード追加(insert時のみ)。両経路(nightly Nodeジョブ scripts/sync-sheets.ts=main / エンドポイント /api/cron/sheets-sync=deploy)に反映。PR #49。
- `scripts/sync-estimate-amounts.ts`: 見積sheet→deals反映のバックフィル/同期。SA `aujust-sheets-reader@aujust-sales-automation.iam.gserviceaccount.com` で読む。

**見積sheetの場所**: 共有ドライブ内 **フォルダ「03client2」(id 0B4U7jwDkjHb_Z2Itbm96SW9nTWc、kim所有)** 配下の あかさたな索引→クライアント→案件フォルダ に格納。1321案件/1095ユニークsheet。各sheetの所有者は nishi 等バラバラ。

**SAアクセス(確定・稼働中)**: 見積sheートは kim のマイドライブの多数フォルダ(03client2/1project/案件別PJフォルダ 等)に散在するためフォルダ共有では不完全。**DWD で kim を impersonate** が正解(2026-07-31 kim が Admin Console でドメイン全体委任に client_id `110910358431552197763` / scope `spreadsheets.readonly` を登録済み)。`ESTIMATE_SYNC_SUBJECT=kim@orgiast.jp` で稼働。Sheets API は user毎60読取/分制限のため、スクリプトは値取得1回化+タブ名フォールバック+429リトライ+並列5。

**稼働状況**: 手動バックフィル済(733件更新/574不変/突合不可12/タブ無2/アクセス0)。受注売上合計 ¥903M→¥314M、FY2025確定 ¥285M→¥108M(誤値除去=ダッシュボードは過大表示だった)。夜次同期 `.github/workflows/estimate-amount-sync.yml`(毎日01:00 JST、PR #51)で継続反映。突合不可の12件は deal_code=null かつ title が C列案件名と不一致(title=会社名/「内容」「案件名」等のゴミ行)。

**案件ルート(流入経路)**: 案件一覧シート(14RC6og)の **AK列=案件ルート**(E列=見積URL)を `deals.deal_route` に反映(migration 0050、scripts/sync-deal-routes.ts、nightly組込 PR#53)。1見積URL=1案件で1ルート(分割請求で複数行でも1件)。値: 紹介/アイミツ/自社WEB/新規/展示会/その他/折口様(17)/テレアポ（自社)/リピート/既存/問い合わせ。UI: /inflow に「案件ルート別(distinct URLで1案件カウント)」集計、/deals に絞り込み+🧭バッジ。**「1URL=1案件」は金額だけでなく件数・流入経路など全集計の原則**(kim 2026-08-03)。

**案件一覧シート(14RC6og)** ≠ EXISTING_PROGRESS_SHEET_ID。タブ「案件一覧」: A=期,**B=予算項目**,C=顧客名,D=実施計画URL,**E=見積書URL**,F=範囲(管理画面（正式）※シート名変更禁止!A2:AE2),…,**AK=案件ルート**,AL=ご入金済み,AM=残金。

**受注の定義 = B列(予算項目)が「確定」or「納品完了」**(kim 2026-08-03)。B列値: アプローチリスト/失注/納品完了/確定/Aヨミ等。sync-deal-routes.ts が B列→deals.status(確定/納品完了→受注、失注→失注、アプローチリスト/ヨミ→進行中)+forecast_yomi(確定/納品完了→確定、Aヨミ→A…)を1URL=1案件で同期(PR#54、既存99.3%一致)。

**商材(product_type)= 見積sheート管理画面 P列「商品カテゴリ」が正**(2026-08-03 kim「シートの商品カテゴリのまま・分けない」確定)。値: イベント/ブース/映像制作/WEB/学会/その他(domain 0051/0052で拡張)。**注意: シートはブース案件もほぼ「イベント」登録**でRe ブース/社内イベントを区別しない→アプリでも分けない。sync-estimate-amounts.ts が P2 を product_type に同期。sheets-syncは既存product_type上書き停止。title基準のブース再分類は廃止済。

**自社除外**: 顧客「株式会社オージャスト」案件(カフェ運営/倉庫立替/民泊立替 等 内部処理)は営業実績でないため archive 済 + sheets-syncでスキップ(会社名正規化=オージャストで continue)。

**受注率の定義**: 受注 ÷ 案件数(受注/(受注+失注)ではない)。/inflow 案件ルート別で修正済。売上/粗利は 受注確定分のみ/全案件(見込含む)を `?basis=won|all` で切替(既定=won)。**今期=FYは今日基準の currentFy**(2026-08時点=FY2026、FY2027は来期)。/inflow 既定は今期。

**日別数字管理 `/daily`**(2026-08-03 kim): 営業KPIを日別+累積。メール送信/返信(deal_activities mail_sent/mail_received)+返信率、架電(call)、名刺交換(customers.meishi_form_response_id)、受注(won_at)、名刺経由 vs ネット経由(customers.source)の受注比較。**アポ数は call_status='アポ獲得' が未運用で0**(架電時マーク運用 or 別判定基準の指定待ち)。商材フィルタ+期間30-180日。

**FY集計の注意**: FY=10/01〜翌9/30、ラベルは終了年(fyOf)。受注=won_at / 失注=lost_at / それ以外=expected_close_date でFY判定。**集計は必ず選択FYで絞る**(/inflow 案件ルート別が全期間を出す不具合。紹介受注が全期間190→FY2025絞りで62。PR相当cost-opt-haikuデプロイ)。1URL=1案件はカウント(distinct URL)にも適用。

関連: [[project_aujust_sales_automation]] [[project_aujust_yomi_forecast]]（ヨミ表も sales_amount を使うのでこの正本化の恩恵を受ける）
