# 台帳移行ドライラン
集計時刻: 2026-12-02T20:45:51.208Z。Sheets GETのみ（seisaku-team@orgiast.jp）、シート159行。add・更新・送信なし。

|元ファイル|入力|移行確定|原文照合待ち|重複|終了状態|期限欠落|旧履歴|機械記録|未認識|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|auto-progress-ledger.jsonl|7910|0|91|0|361|432|6143|326|557|
|followup-ledger/ledger.json|159|0|0|144|4|11|0|0|0|
|booth-feedback-ledger.json|40|0|0|0|37|3|0|0|0|
|feedback-100oku-ledger.json|31|0|0|0|0|0|0|31|0|
|feedback-issue-ledger.json|13|0|0|0|0|0|0|13|0|
|feedback-progress-ledger.json|15|0|0|0|0|0|0|15|0|

入力 = 移行確定 + 原文照合待ち + 重複 + 終了状態 + 期限欠落 + 旧履歴 + 機械記録 + 未認識（各ファイルでassert）。合計8,168件。移行確定0件、原文照合待ち91件。
初回417件の仮候補をレビューし、自動登録・session-progress-checkの326件を機械記録に分離した。残り91件もdeadlineAtは監視期限で、依頼の実納期と確認できないため確定扱いしない。生成根拠: auto-progress-ledger.mjs:119–126、stop-gate-runner.mjs:199/370（現在+2日、最低6〜24時間）。
auto-progressはsessionId（check行はlabelも含む）ごとの最新版を採用。別セッションも依頼内容の完全一致で重複判定し、ID・出典URL・シートのセッション参照とも照合。期限・担当の推測補完なし。
followupローカルはクラウド退避、boothはresolvedAt/lastStatusで分類。feedback3種は評価キャッシュ・Issue対応・通知記録。終了状態は元データの表示であり金さん承認の認定ではない。
91件の次工程はtranscriptPath等の依頼原文と実納期をAIが照合してから、依頼ID・期限・担当・次回確認を揃えた移行案にすること。今回は指定どおり読取・ドライランだけとし、これらを新規登録していない。
未認識557件も入力から黙って落とさず別枠計上。ledger-source-snapshots/に取得時点の6ファイルをローカル保存した。
## 依頼台帳の点検
重複ID: 0件。期限・担当PC/AI・次回確認のいずれかが空欄: 81行。状態矛盾・「済」の金さん承認は今回の移行候補集計とは分け、元会話証跡による点検対象とする。

## owner-pc / owner-ai の是正案

### ownerPc
|原値|件数|
|---|---:|
|14|1|
|19|2|
|008|24|
|000|39|
|015|4|
|018|4|
|空欄|36|
|011NEXT|33|
|014|2|
|004|4|
|019|10|

### ownerAi
|原値|件数|
|---|---:|
|claude|12|
|空欄|9|
|Claude Code|100|
|Grok Bot|1|
|ふわ|2|
|どっと|1|
|Claude Code（000）|1|
|Grok|3|
|グロボ|17|
|New Bot|1|
|辞書bot担当・重複|1|
|金不在機関の対応bot|9|
|経理・数字bot|1|
|個人の用事bot|1|

owner-pc: 数字14は014へ、011NEXT等はfleet-pc-mapの実在別名と照合して011へ統一。空欄は案件担当表・依頼元の実記録から埋め、生成PCだけでは担当PCにしない。
owner-ai: claude / Claude Code（000）はClaude Codeへ（PCはowner-pcへ分離）。どっと / dot / Dot はドットへ統一する案。グロボ・ふわは別主体のまま。New Bot等は実体ID照合後に決定。空欄はログの実行主体を確認して補完し推定しない。今回は全件提案のみ。

## ふわの点検定義
config/fuwa-canonical-audit.json に ledger-integrity（duplicate/status-conflict/due-owner-next-check/kim-only-completion）と unregistered-requests（conversations/all-email-accounts/Beeper-all-services-direct-and-group）が存在する。正本「ふわの定期点検」にも既存。

候補・除外の行別証拠: LEDGER-MIGRATION-DETAIL.json。シート読取スナップショット: LEDGER-SHEET-SNAPSHOT.json（ローカル保存、PRには含めない）。
