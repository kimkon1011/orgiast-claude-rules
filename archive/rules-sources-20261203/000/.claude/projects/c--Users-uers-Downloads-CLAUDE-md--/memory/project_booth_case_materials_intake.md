---
name: project-booth-case-materials-intake
description: ブース制作アプリが案件フォルダの資料を全部読む仕組み(直添付+Gemini夜間ダイジェスト)。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 6afcf609-aca5-45f8-9a17-c3b0e0ced6f4
  modified: 2026-08-28T03:04:15.255Z
---

# ブース制作アプリ 案件資料の取り込み (2026-08-20 実装・実機検証済)

kim の実運用課題「Googleスライドで作った測定結果やパース検証をアプリに上げたい/毎回フォルダ全部を読んで生成したい」への回答。
[[project-booth-production-app]] の一部。commit `a2e5e66`。

## 2層構成
1. **直添付レイヤー** `src/CaseMaterials.js` → `Case_collectCaseMaterials(c, opts)`
   - `Case_resolveProjectRoot` から**深さ5**を走査。`01企画・提案` 等どのサブフォルダでも拾う(置き場所の指定は不要)
   - 対象 kind: pdf / slides / docs / pptx / image(png,jpeg,webp,gif)。**pptx は Drive REST v3 で Slides 変換→PDF**
     (`CaseMaterials_pptxToPdf`。変換物はアプリ親フォルダ `1Yt1E9En7K8tMVONET32KgHkMWR4jWT8t/_変換キャッシュ` に
     `conv_<元fileId>_<元lastUpdated>` 名で保存・再利用。案件フォルダには置かない=再スキャン汚染防止)
   - 除外は**ファイル名 + folderPath の二段**。folderPath 側は金額語のみ(`見積|請求|支払|入金|発注書|契約`)。
     「01企画・提案」の*提案*に誤爆させないため path 側に提案系を入れてはいけない
   - **画像に最低1枠を予約**(`reserveImages`、maxFiles>=3のとき1)。現況写真は `OaETFzjH.jpeg` 等で名前にキーワードが無く常に最下位に落ちるため
   - リンクだけの native Doc(3KB未満)は `too_small_link_only` で除外
   - `opts.unlimited: true` で件数/合計サイズの予算を外す(ダイジェスト用)
   - 呼び出し側の枠: ConstructionPlan callFable5=2 / generate=3 / OperationsPlan=4
2. **Gemini ダイジェスト層** `src/CaseDigest.js`
   - 夜間に `google/gemini-3.7-flash`(OpenRouter・1M文脈・入力$0.375/M)が**全資料**を読み、
     実施計画書の `Claude_案件資料ダイジェスト` シートへ作り置き。生成側は `CaseDigest_load(c)` を cachedContext に入れるだけ
   - **1実行=1チャンクで部分保存し次回起動で再開**(`maxChunksPerRun:1`)。6分制限で払ったトークンを捨てないため
   - 資料の**フィンガープリント(SHA-256 of fileId:lastUpdated)**が前回と同じ案件は Gemini を呼ばない=課金ゼロ
   - チャンクは**元サイズ15MB**まで。変換+base64 は送信直前にそのチャンクだけ(全件先に encode するとGASのメモリが溢れる)
   - 本文は Sheets の1セル50,000文字上限に対し 40,000文字ごとに行分割(`CaseDigest_splitForCells`)
   - トリガー 01:00〜04:00 の30分刻み7回。**新規案件着手の締切 2.5分**と案件内予算 3.5分は別物
     (同じ4.5分を使うと 4.4分で着手→6分超で死ぬ。実際に踏んだ)
   - キーは Script Properties `OPENROUTER_API_KEY`。投入は `Admin_setOpenRouterKey`(値は返さない)

## 実機で分かった事実(C0039 医療法人阡周会様)
- 変更前は 13ファイル中 **3件**しか拾っていなかった。9.4MB pptx はサムネのみで中身が読まれず、
  Claude 添付は `isPdf` で弾かれていた → 変更後 10件、pptx は **4.2MB PDF** に変換され `attachable: true`
- ダイジェストが pptx から「青 11m×5本」「既存固定金具 片面8箇所」、現況写真から外壁の色・幕板位置を抽出。出典ファイル名付き
- 1チャンク $0.0093 / 4チャンクで1案件約$0.05。以降は資料が変わらなければ0
- **社外見積フォルダ経由の混入**(`見積り（社外見積もり）/施工会社/株式会社オージャスト.pdf`)は実機で初めて判明。
  ファイル名だけの除外では防げない

## 検証導線(読み取り専用・コマンドキュー)
- `_debug_caseMaterials(caseId)` … 選ばれた資料 + **除外されたものと理由**
- `_debug_attachProbe(fileId)` … 変換後の mimeType/bytes/attachable
- `_debug_caseDigest(caseId)` … 対象ファイル一覧・fingerprint・本文の先頭
- Gemini/OpenRouter は `{"type":"file","file":{"file_data":"data:application/pdf;base64,.."}}` 形式。
  **pptx を直接受けるAPIは存在しない**(Gemini公式も「PDF以外は実質ダメ」)ので変換は必須 → [[feedback-office-formats-need-pdf-conversion]]

## 規模の実測(案件差が大きい / 2026-08-21)
- C0039 医療法人阡周会様(病院の外壁イルミネーション装飾): **10ファイル / 4チャンク / 完走 $0.033**
- C0038 株式会社グリーンエナジー＆カンパニー(サステナブル経営WEEK[秋]2026 — 脱炭素経営EXPO):
  **46ファイル / 5チャンク / 1チャンク $0.021 → 完走 $0.10前後**。`_debug_caseMaterials` の11件は
  予算6件で絞った後の数字で、`unlimited` にすると46件になる。案件によって4倍以上ぶれる
- 1/5チャンクの時点で DIC番号(GECグリーン DIC 2576)・トラス部材の内訳・小間番号(E9-22)・
  背面壁 W7,500×H2,980 まで抽出できていた。抽出精度は実用水準

## ✅ 解決: 夜間ダイジェストが完走しない / 自己生成物の読み直し (2026-08-26・commit b4aac35)

5晩(7スロット×5)回しても C0038(株式会社グリーンエナジー＆カンパニー / サステナブル経営WEEK[秋]2026 —
脱炭素経営EXPO)が 1/5 チャンクのままだった問題を、原因3つとも塞いで**実機で完走**させた
(state=完了 / 6-6チャンク / 7,827文字。`_debug_caseDigest` で read-back。旧 4,238文字の部分版から更新)。

**真因の切り分け(実測で1つ棄却した)**: `listFailureCounters` は `digest:[]` = 空だった。
つまり「`DIGEST_FAIL_` が5に達して永久スキップ」ではなく、**毎晩リストの後方まで到達していなかった**が真因。

**入れた対策(実装=Codex / 設計・レビュー・検証=Claude・57 tests green)**
1. **台帳による優先順** `CASE_DIGEST_LEDGER`(Script Properties・JSON `{caseId:{s,d,t,c,p}}`)。
   `CaseDigest_orderCases(cases, ledger, nowMs)` が「未着手 → 部分(古い順) → 完了(古い順)」に並べ替える。
   **順序決定で Drive/Sheets を一切呼ばない**のが要点(従来は skip 判定のために全案件のフォルダを走査し、
   その数秒×39件で 2.5分の着手締切を食い潰していた)。完了案件の再確認は 20時間に1回へ間引く
   (`CASE_DIGEST_RECHECK_MS`)。台帳が 8,000字を超えたら完了案件の古い順に間引く
2. **チャンク単位フィンガープリント** `CaseDigest_chunkFingerprint`。シートの `チャンクN要約` 行の **B列**に
   そのチャンクの fp を保存し、`CaseDigest_parseProgress(rows, fp, total, chunkFingerprints)` が
   **インデックスでなく fp 一致**で要約を再利用する。資料が1件増えて5→6チャンクになっても既存要約を捨てない。
   B列 fp が無い旧シートは従来の「全体fp一致 かつ 部分」でのみ再利用(後方互換)。
   `CaseDigest_runChunks` は nextIndex 前方走査から**欠損インデックスの穴埋め**へ
3. **アプリ生成物の除外** `CaseMaterials_isAppGenerated(label, caseId)`。`<caseId>_` 始まり / `Claude_` 始まりを
   `reason: 'app_generated'` で除外。**`議事録` を含む名前は残す**(一次情報)。
   `_初版` `スライド` `手順` のような語での除外はしない(顧客・主催者の資料に誤爆する)。実測 46→44件
4. **部分の滞留の逃げ道** `CaseDigest_shouldFinalizePartial`: 部分のまま5日経過かつ1チャンク以上済みなら
   その時点の要約を統合して完了にし、シートに `注記` 行(`資料の一部のみ反映(M/Nチャンク)`)を残す。
   `CaseDigest_load` は注記があれば本文先頭に注意書きを付ける
5. **失敗カウンタの期限切れ** `CaseDigest_shouldSkipByFailure({n,lastMs,nowMs})`: n>=5 でも
   最終失敗から3日経過したらカウンタを捨てて再開する。優先順を変えた結果**大型案件が毎晩先頭に来るため、
   6分制限で殺されるとカウンタが積まれて永久停止しやすくなる**のを防ぐ(5回打ち切り自体は §2.8.2 で維持)

**実測コスト**: 1チャンク $0.018〜0.032、6チャンク+統合で約 $0.12。9分で 1/6 → 6/6 まで到達
(コマンドキューに `CaseDigest_buildForCase` を複数投げると1パスで順に消化し、6分で切れても次パスで再開する)。

**nightlyRun の実測(2026-08-26 14:21 手動実行)**: `done: true` / `remaining: []` = **1回で全案件を走査できた**
(旧実装は 2.5分で打ち切られていた)。ただし37件が `ダイジェスト対象として送信可能な資料がありません` で error。
これは案件フォルダが無い旧案件で、変更前から同じ。**この error は毎回 `DIGEST_FAIL_` を積むので、
5回で打ち切られて以後スキップされる**(設計どおり。3日で期限切れ→また5回試す)。
なお `CaseList_listAll()` には **caseId の重複行がある**(C0010 が2回出た)。

**未解決(小・実害$0.02/回)**: 完了案件のスキップ判定が一度だけ効かず、C0038 の統合(merge)が再実行された
(`chunksSent: 0` なのに $0.022)。直後に読み取り専用 probe `_debug_digestSkipProbe(caseId)` を足して実測すると
`fpEqual: true / stateEqual: true / skipWouldApply: true`= **その時点では条件成立**。
つまり nightlyRun 実行時のみ不成立で、原因は未確定(書き込み直後の Drive `lastUpdated` が落ち着いていなかった等の
推測しかできない)。**断定しないこと**。次の夜間実行で再発するかを probe と `chunksSent`/`chars` の変化で見る。
チャンク単位fpのおかげで再送は0チャンクなので、無駄は統合1回分にとどまる。

## ✅ Layer2 (生成への実効) 確認済 — ダイジェストは生成物に効いている (2026-08-26)

`Phase2_ConstructionPlan_callFable5_setup('C0038')`(株式会社グリーンエナジー＆カンパニー / サステナブル経営WEEK[秋]2026 —
脱炭素経営EXPO)をコマンドキューで実行し、生成物 `construction_plan_setup_C0038_*.json`(5,195字)に
**ダイジェスト由来の実値が載っていることを目視確認**した:
小間番号 **E9-22** / トラス全高 **H3600** / パネル壁 **H2980** / 白色フロアタイル **460枚** / 幕張メッセ5ホール。
加えて出展要項PDF由来の アンカー穴50mm以内・違反1本20,000円・残業45,000円・音量規制75dBc まで反映。
**案件一覧の行には `boothSize` すら空**なので、これらの寸法・小間番号・枚数は**ダイジェスト以外の入手経路が無い**
= 作り置きが生成へ流れている証拠になる(プロンプトが渡すのは clientName/caseName/会期/boothSize/venue だけ)。
`GECグリーン DIC 2576` は未出現だが、設営手順パートに色指定は不要なので**欠陥ではない**。
実測コスト: input 3,670 + cache作成 13,656 + output 3,500 tok ≒ **$0.37**(opus-4-8)。

注: 関数名は `callFable5` だが実モデルは `CLAUDE_MODEL_HQ = 'claude-opus-4-8'`(`src/ClaudeClient.js`)。
**名前だけの残骸で §1.16(Fable5 全用途禁止) 違反ではない**。毎回紛らわしいので先に定数定義を見ること。

## ⚠️ コマンドキューは死んだ invocation のコマンドを黙って失う (2026-08-26 実測)

`processCommandQueue` は cmd ファイルを**読んだ直後に `setTrashed(true)` してから実行**する(並走シャットアウトの第2防衛)。
このため 6分制限やロック競合で invocation が死ぬと、**コマンドは痕跡なく消え result も出ず誰にも通知されない**。
実測: `cmd_l2gen0826b.json` は trash されたのに `result_l2gen0826b.txt` が生成されず、消えた。
上記 Layer2 の生成物は実際には並行セッションが投げた `cmd_l2setup0826` の成果(result の jsonFileId で一致)。
**結果ファイルが出ない=「実行されなかった」ではなく「実行途中で死んだかもしれない」**。再投入前に副作用物
(この場合 `construction_plan_*` )を Drive で検索して二重生成を避ける。[[feedback-distributed-tooling-silent-noop]] の同型。

なお同じ検証を並行セッションが同時刻に実行していた($0.37 の二重実行)。50セッション並行では
**コマンドキューは共有資源**なので、キューへ投げる前に直近の `result_*` を見て他セッションの実行中作業を確認する。

### ✅ 対策を実装・実機検証済 (2026-08-27・commit `0640f14` + `6a5dc19`)

1. **受付マーカー `running_<uniq>.txt`**: cmd を trash する**前**に作り、`result_*` を書いた**後**に消す。
   → `running_*` が残っている = 実行中に死んだ、と機械的に判別できる
2. **stale 回収**: 起動時に作成から12分(6分制限の2倍・`CMD_RUNNING_STALE_MS`)以上のマーカーを回収し、
   `result_*` へ `died before writing result` と**「副作用が残っている可能性がある」警告**を書いて消す
3. **`_debug_queueInFlight()`**(読み取り専用・ホワイトリスト登録済): `pending` / `running`(ageMs付) /
   `recentResults`(直近30分) を返す。**キューへ投げる前にこれを叩けば他セッションの実行中コマンドが見える**
   = 二重実行の防止導線。実測でも並行セッションの `CaseManualPdf_find` `_debug_caseMaterials` 等が見えた
4. 純関数 `_cmdQueue_markerName` / `_uniqFromName` / `_selectStale` / `_sameArgs` を切り出し
   `test/commandQueue.test.mjs` で検証(3件)。実装=Codex / 設計・レビュー・検証=Claude

**実装直後に踏んだ罠**: `_debug_queueInFlight` がループ先頭で**全ファイルの本文を読んでいた**ため
溜まった `result_*` の数だけ Drive 往復し、1回 **173秒**かかった(このフォルダは result が数百件溜まる)。
種別と鮮度で絞った後にだけ本文を読む形に直して **60秒**に短縮(`6a5dc19`)。
**Drive のフォルダ走査系はメタデータ(getName/getDateCreated)で絞ってから getBlob する**のが鉄則。
なおこの遅さは「死んだ」と誤診しやすい(実際に一度誤診した)。**遅いのか死んだのかは result の ts と
マーカーの startedAt の差で判定する**こと。

### housekeep: 溜まった result_* を退避する (2026-08-27・commit `40189e4`)

`CmdQueue_housekeep({dryRun, olderThanDays=3, limit=50})`。`result_*` のみを
キューフォルダ直下 **`_archive/YYYY-MM`**(id `1LQ2CGFowrS_fjQMhPgCgrXOrWRRSZijB`)へ **move**
(Drive のファイルは削除禁止)。`cmd_` は未実行の指示・`running_` は stale回収の担当なので触らない。
`folder.getFiles()` はサブフォルダの中身を返さないので、退避した分は以後の走査に乗らない。
トリガーは増やさず `processCommandQueue` から**24時間に1回**だけ呼ぶ。

**設計上の要点(レビューで直した2点)**:
- **最終実行時刻は実行前に記録する**。`finally` で更新すると6分制限で殺された時に更新されず、
  毎分 housekeep を再試行して**キューの消化パスを毎分殺す**(制御チャンネルの死)。1日スキップの方が軽い
- **1パス50件**まで。`moveTo` は1件ずつ Drive 往復で、キュー消化と同じロック内で走る

**実測(2026-08-27)**: `result_*` は **378件**(最古 2026-06-02)溜まっていた。
120件/パスで4回流して **320件を退避・failed 0**、残り67件(3日以内)。1パス120件の実処理は約140秒。
効果は走査系コマンド1本の往復で測れる: **173秒 → 60秒(I/O順序の修正) → 9秒(退避後)**。
`_debug_queueInFlight` の startedAt と result の ts の差で測る。

## 運用3日目の実測 (2026-08-28) — チャンク単位fp再利用が実データで効いた

- C0038 の資料が **44 → 47件**に増え全体fpが変わった(`008b71c2…` → `c936ba2f…`)。手動 `CaseDigest_buildForCase` **1回**で
  `state=完了 / 6-6チャンク / chars 8,000 / chunksSent: 1 / $0.038`。
  **新しい1チャンクだけ課金し残り5本は再利用**＝旧設計なら6チャンク全部やり直し。設計の狙いが実データで確認できた
- ただし**夜間の自動実行 8/28 04:07 JST の1回は失敗**(`listFailureCounters` で `C0038: n:1 / blocked:false`)。
  **書き込みが一度も発生していない**(生成日時が 8/26 のまま)ので「最初のチャンクを終える前に落ちた」。
  6分制限が濃厚(この案件は 13MB の PDF を含み base64 化+送信が重い)が**未確定**。実害は1晩遅れるだけで進捗は失われない
- **走査順を台帳ベースにした副作用**: 全案件が毎スロット試行されるので**失敗カウンタの消費が約7倍速**になり、
  資料が無い旧案件30件以上が**1晩で n:5 / blocked** に到達した(8/27 02:28 JST)。日数化を入れたが
  **既存の n:5 は3日クールダウン待ち**(8/30 02:28 JST 以降に自動再試行)。`C0032` は `__DELETED_E2E_TEST__`＝本番に残るテスト残骸
- `listFailureCounters` の読み方: `n`=失敗した**異なる日数**(日数化後) / `blocked`=打ち切り中 / `lastAt`=最終失敗時刻。
  **カウンタが残っている = その試行は成功していない**(成功時のみ `deleteProperty`)

## ⚠️ キューの「未 trash」を死亡判定に使わない (2026-08-28)

「cmd が3分 trash されない＝トリガーが死んだ」と判断したが**誤り**。実際は約2分遅れで正常実行された
(11:18 投入 → 11:20:45 result)。**トリガー起動に数分の揺れがある。5分は待つ**。
この件では推測を2回外した(①キューのトリガーが死んだ ②C0038 が blocked に落ちた)。
どちらも症状から一番ありそうな話を先に書いてしまった。**実測してから書く**。

## 索引の要約
- 直添付+Gemini夜間ダイジェスト。完走しない問題とLayer2反映は2026-08-26に解決/実測合格。キューtrashでcmdが黙って消える。触る前に読む
