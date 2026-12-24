---
name: project-booth-production-app
description: 展示会ブース制作6フェーズ全工程支援アプリ。MVPは第一段階のみ・GAS Container-bound。コード完成、user側でOAuth+APIキー登録後にテスト
metadata: 
  node_type: memory
  type: project
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# ブース制作アプリ（展示会ブース制作 案件支援システム）

オージャストの展示会ブース制作（医学会併設企業展示、REブース等）全6フェーズを一気通貫支援する社内アプリ。

**Why**: 既存資産（見積テンプレ、実施計画テンプレ、Growiマニュアル13Parts、タスク×マニュアル対応表）が揃っており、それらを Claude で結合すれば提案〜アフターまで自動化できる。手動運用の属人化解消が目的。

**How to apply**:
- ローカル: `c:\Users\uers\Downloads\ブース制作アプリ\` (CLAUDE.md + src/ + .clasp.json)
- 構想元: <https://docs.google.com/document/d/1ZCuYUGMz92WQlrfO96tQBhcEuZJ-1_bw1dvtGXs37yk/edit>
- **MVP = 第一段階のみ**。出力: デザイナー依頼文初版・見積初版・全体スケジュール初版（各 Claude API 経由）
- プラットフォーム: GAS Container-bound（案件一覧 Sheet バインド）+ サイドバー UI ([[feedback-gas-clasp-unified]] 準拠)
- マニュアル参照は [[feedback-growi-export-rule]] 準拠（Drive 一次ソース、WebFetch禁止）

**実IDs（2026-05-25 配置）**:
- Drive 親フォルダ: `1Yt1E9En7K8tMVONET32KgHkMWR4jWT8t` (My Drive 直下 `ブース制作アプリ`)
- 案件一覧 Sheet: `1mEa2mLEz0fv7RJIjRu9XsdwzJ-J-DcWw_E0Hyl7ll5A`
- GAS Script: `1aYHQBPvVdw8CvdLZS1-C23R6dSSZB_8B51UqFxMpRiQunTLDdAUqq-pB`（案件一覧 Sheet にバインド済み）

**実装ロードマップ進捗（2026-05-25時点）**:
1. ✅ CLAUDE.md 仕様
2. ✅ Drive フォルダ + 案件一覧 Sheet 作成
3. ✅ GAS プロジェクト作成 + clasp 紐付け
4. ✅ 全モジュール実装（Code/CaseList/ConfirmationSheet/ManualLoader/ClaudeClient/Phase1×3 + UI）
5. ✅ clasp push -f で反映済み
6. ⬜ ユーザー側で OAuth 承認 + Claude API キー登録 + 1案件完走テスト
7. ⬜ 見積/スケジュールテンプレの明細セル位置 fine-tune

**測定結果/パース検証など「Googleスライド」の取り込み (2026-08-19 実装・実機検証済)**:
- 置くだけで読まれる: 案件の制作フォルダ配下(depth4、`00預かり素材` 含む)に Google スライドを置く / メニュー「ブース制作アプリ→預かり素材PDFをアップロード」(分類に `実測_` `パース_` 追加)。**PDF書き出し不要** — `ClaudeClient` が native Slides/Docs を `getAs('application/pdf')` で変換して添付する(実機: Slides→application/pdf 223KB attachable)。
- **拾われる条件はファイル名キーワード**(`_Phase2_findDesignDocs` の designKeywords)。`測定|実測|採寸|寸法|現調|下見|検証` を追加済み。ここに無い語だけの名前は**黙って無視される**のが過去の穴だった。excludeKeywords(出展マニュアル|申請|申込|見積 等)に当たる名前も除外。
- 施工手順書/運営計画の Claude 添付は `isPdf || isSlides`(件数上限 slice(0,1)/(0,2) は6分制限対策で不変)。測定系サムネは専用ルールに分離し、パース/完成イメージ枠を奪わせない。
- 実機検証は読み取り専用コマンド `_debug_attachProbe(fileId)` / `_debug_findDesignDocs(caseId)` をコマンドキューに投げる(結果 `result_*.txt`)。

**ハルシネーション防止**: [[feedback-no-hallucination-business-data]] と [[feedback-rename-dict-belt-and-suspenders]] 準拠。
- ClaudeClient_baseSystemPrompt で「入力にない情報は捏造しない」を全 API 呼び出しに付与
- 不明事項は本文に書かず JSON の `confirmations` 配列に列挙 → ConfirmationSheet_appendItems で案件 Drive フォルダの「確認シート」に積む

**運用メモ**:
- 第二〜第六フェーズは CLAUDE.md 内の「将来フェーズ」に保持、MVP 完走後に増分実装
- Claude モデルは Opus 4.7 (`claude-opus-4-7`)、Prompt Caching 対応（マニュアル context は ephemeral cache）
- Apps Script の onOpen で「ブース制作アプリ」メニュー登録、サイドバーから操作

**客様連絡集約機能 (Phase 2.5)**:
- 4チャネル統合（Gmail / Chatwork / LINE / Messenger）→ CLAUDE.md §3.1
- **重要: Gmail は seisaku-team@orgiast.jp** の受信箱を見る（kim@orgiast.jp ではない）。Gmail delegation か seisaku-team 所有 GAS で受信→共有 Sheet 経由のブリッジが必要
- LINE/Messenger Webhook は GAS Web App では遅延しがちなので、Vercel/Cloudflare Workers などの別アプリ経由
- 名寄せ（複数チャネル同一クライアント）が課題

## レイアウト画像プロンプト生成の精度改善 (2026-08-10)
グリーンエナジー実案件で「ChatGPT生成画像 vs デザイナー実パース」比較→乖離5点を Phase2_LayoutPlan.js のプロンプトテンプレで修正:
①寸法優先順位(議事録実寸>案件情報>最後に3M×3M。勝手に3×3へ丸める禁止) ②床は議事録決定優先(白床パネル等。市松を既定にしない) ③ゾーニング必須(商談/実機展示ステージ/バックヤード+カーテン) ④大型ブース機材の英語語彙辞書(トロマット緑帯/クランプトラス黒/ステージプラットフォーム/LEDチューブ/司会台/85インチ斜め) ⑤シーン5種化(俯瞰CG SketchUp風=デザイナー提案書視点を追加)。
再生成で 9000×8100 L字・3面開放・白床・背面2980ファブリック・商談4セット・セミナーゾーン85インチ吊り・バックヤード が全プロンプトに反映されることを確認 (議事録連携 Case_loadClientContext が効いた)。
残改善: デザイナー確定図面PDF(トラスH3600等)を預かり資料アップすれば図面寸法まで反映可。
※顧客コンテキストは重い生成関数で6分制限を圧迫→ GAS側12,000字cap + API側原文抜粋3,000字/件cap 済。

## 次回MTGアジェンダ機能 + master taskシートの実レイアウト (2026-08-18)
`Phase_MeetingAgenda_generate(caseId)` 追加(仕様=repo `codex-task-meeting-agenda.md`、実装Codex/verify Claude)。議事録+メール(Case_loadClientContext)・master残タスク・`Claude生成物`一覧から、アジェンダ/未完了宿題/要更新書類を実施計画書 `Claude_次回MTGアジェンダ` シートに出す。**既存書類は自動書き換えせず「▶パネル機能をチェック」の指示に留める**。
**master「正式：reブースタスク進捗管理表」task シートの実レイアウト(実測・コード側の推定と違った)**: 1イベント=3列ブロック(先頭M列13、以降3列おき)。行9=次MTG(`=MIN(FILTER(IMPORTRANGE(実施計画書,"task!$F$2:$U$2")…))` だが**多くの列で#N/A/#REF!**→先頭`#`は未定扱い必須)、行11=残/済/不要集計+タスク表ヘッダー(D=項目)、**行12=ブロック見出し(名前/日付/進捗)、行13〜=実タスク**、3列は`[担当者名,日付,進捗]`で状態は3列目(済/不要/進行中/空)。**最終行409まで走査してはいけない**: 本体は231行付近で終わり232-234空行、235〜は集計対象外の旧タスク行(シート自身の式もCC15:CC234止まり)。D列空行3連で打ち切る。無視すると残215件(正:123件)になる。

## 案件一覧シート O列の衝突（2026-08-19 発見・実害あり）
案件一覧の列は `M=master SS ID / N=master col / O=残タスク / P=済 / Q=不要 / R=進捗率 / S=master同期日時`（実測）。ここに `Case_refreshClientContext` が顧客コンテキスト本文(最大4万字)を**同じO列**へ書いていた。毎日3:15の `MasterSync_pullProgress` が残タスク数で上書きし合う。
**実害**: `Phase1_Estimate.js` がO列を「ヒアリング/議事録」として読み Claude プロンプトに入れているため、3:15同期後は議事録の代わりに残タスク数(例:`21`)が顧客コンテキストとして渡っていた＝見積初版の品質が静かに劣化。→ 保存先をT列(20)へ分離して修正(Codex委譲)。既存O列データは移行せず放置(次回取り込みからT列が埋まる)。
**教訓**: 「列15に書く」系のコードは、その列を**別の書き手が持っていないか**を必ずヘッダー実測で確認する。ClientContext のコメントは「M列は触らない」と書いてあり隣のO列の所有者に気付いていなかった。

## 🙋アサイン依頼の本番検証と確定仕様 (2026-08-19)
実案件(C0038 グリーンエナジー/会期9/09)でパネル▶を本番実行し、アサイン依頼シート(`1a3VlFzkuH8jMJZhIPZPekWfdpJ7NgPo5p3fQqHelzmU` シート`マスター`)に施工スタッフ行(AX〜BL)とイベント関連行(L〜V)が正しい列で着弾、パネルD列にDocリンク・F列に✅が出ることを read-back で確認済み。検証行は削除して原状復帰。
**本番実行で判明して直した4点**: ①PJコードは自動生成(日本語社名→英字が取れず`XXX`)ではなく **master task のその案件列の6行目=実施計画書名から `\d{6}[A-Z]{3}` を抽出**するのが正（例`260909GRE`）。取れた時は特記の「自動生成(要確認)」を出さない ②小間面積(BA)は案件一覧の`boothSize`が**BulkImport で埋まらず常に空**なので生成JSONに`construction.boothArea`を持たせて補完。プロンプトは**寸法(mm)優先→コマ数×9㎡は寸法が無い時だけ**(コマ数優先だと9コマ=81㎡になり実測72.9とズレる) ③Doc URLは`DocumentApp.getUrl()`(=`docs.google.com/open?id=`)ではなく`/a/orgiast.jp/document/d/<id>/edit`を組み立てる ④`eventStaff.positions[].fee`は0を禁止(通話フォロー=立会時間×1,000円)。0だと依頼シートに0円で載る。
**追加した管理コマンド**(CommandQueue whitelist): `_admin_deleteAssignRows(rows, expectTsPrefix)`(A列タイムスタンプ照合・最大5件・降順削除)、`_admin_replaceMasterProducers(oldNames,newName,{dryRun})`(task 8行目=制作P のみ置換。9行目でなく**同じ8行目の隣の列が制作D**なので3列刻みの先頭列だけを対象にする)。
**注意**: A列タイムスタンプは`getValue()`が Date を返すため ISO文字列(`2026-08-18T11:18:16Z`)では照合できない。**JST表示形式(`2026/08/18 20:18:17`)で照合**する。

## master task シート B列=フェーズ列（2026-08-26 実測）と第四フェーズ廃止
`task` シート行11がタスク表ヘッダー: `A=ｶﾃｺﾞﾘ / B=ﾌｪｰｽﾞ / C=小カテゴリ / D=項　　目 / E=○× / F=金額`。
**B列がフェーズ列で、フェーズが変わる行にだけラベルが入り以降は引き継ぐ（スパース）**。実際に出る値:
`営業 → 初動 → 対応 → 基本 → 設定 → 失注 → 受注 → 【第1ﾌｪｰｽﾞ】 → アサインチームへ統合予定 → 【第2ﾌｪｰｽﾞ】 → 【第3フェーズ】 → 【第4ﾌｪｰｽﾞ】 → 本番前 → 本番 → ｱﾌﾀｰ → ここまでは本番後一週間を目処に → 完了 → 対応 → 必要が出たら着手`。
**表記ゆれ注意**: `【第3フェーズ】` だけ全角「フェーズ」、他は半角カナ `ﾌｪｰｽﾞ`。比較前に NFKC 正規化が必要。
**【第4ﾌｪｰｽﾞ】の実体は「本番前の最終チェック」**(発送チェック/PDF化/印刷依頼/【7日前】スタッフ連絡/ネガティブチェック4/クライアントMTG4)。kim 判断(2026-08-26)で第四フェーズは廃止し**第三フェーズへ統合＝6段階**にする。この判断の適用範囲は**実行パネルのみ**で、master task シートの123行・21案件の進捗列は変更しない。
→ 当日案内(Phase4_DayBrief、本番1週間前に送る)は旧第四フェーズ所属なので、統合後は**第三フェーズ**に入るのが正。「本番当日」に載せると誤り。

## 案件一覧 G列「現在フェーズ」は使ってはいけない（2026-08-26）
`BulkImportFromTaskMgmt.js:224` が取り込み時に全案件へ `phase: 2` を固定で入れており、以後メンテされていない実質定数。
「この案件は今どの段階か」を出したい時は**案件一覧 D列(出展期間開始)/E列(終了)からの逆算**を正とする。
G列を信じると全案件が同じフェーズ表示になる。
