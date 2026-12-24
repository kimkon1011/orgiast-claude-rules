---
name: feedback-sheet-tab-name-over-gid
description: スプレッドシートのタブをuserが名前で指示している時は、URLのgidより名前照合を優先する。gidは古い/別タブでコピーされている可能性がある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
  modified: 2026-09-11T07:21:09.917Z
---

user が「下記の『task済シート』に…」のようにタブを**名前で**指示している場合、貼られたURLの`#gid=`を無条件に信用しない。ONBOARDING §2.8.6 に収録済み。

**Why:** 2026-07-22、kimが「task済シート」と名前で指示 + URL(gid=979612331)を貼付。実際にはそのgidは別タブ(アシスタント様一覧、複数の表が混在した構造)を指しており、`task済シート`(gid=1815788147)という正しい名前は**タブ一覧取得で既に画面に出ていた**にもかかわらず、URLのgidを盲信して誤ったタブを集計してしまった。不自然な数字が出て初めて誤りに気付き、kim自身がスクリーンショットで正しいタブを提示して発覚。kim「なんでちゃんと最初から正しいシートを読めなかったの？原因を調べて再発防止して」。

**How to apply:**
1. Sheets API `spreadsheets.get` でタブ一覧(title+sheetId)を取得したら、**userが言及した名前と必ず突き合わせる**
2. URLのgidが指すタブ名と、userが言及した名前が食い違う場合は**名前が一致する方を正**とする(gidは古い/別タブでコピーされた可能性が高い)
3. Drive `read_file_content` は大型・複数タブのスプレッドシートでgidを無視し、タブ名マーカーも付かない切り詰められたダンプしか返さない([[feedback-onboarding-marker-false-match]]と同系統の「ツールの構造的限界を過信する」失敗)。複数タブの大型シートは必ずSheets API(`values.get`に`'タブ名'!範囲`明示)で読む
4. 集計結果が想定と桁違いなら、まず「違うタブを読んでいないか」を疑い、タブ一覧の再取得と名前照合からやり直す
5. 月次集計では「締切日」でなく「依頼日/作成日」で月を区切る方が実態(今月/先月の体感)に近いことがある。締切日基準は進行中の月が不自然に低く出る(未完了タスクが締切日ベースでは反映されないため)

関連: [[project-orgiast-command-center]]の分析タスクで発生。

## 追記(2026-09-11): gidがどのタブにも一致しない場合の切り分けとDWD直読み

x.gd短縮URL→`docs.google.com/.../edit?gid=66516738`をWebFetch/curlで開こうとしたが認証なしで中身が読めず(ログイン画面/400)、`spreadsheets.get`で全39タブのsheetId一覧を取っても**そのgidがどのタブにも存在しなかった**。ブラウザで同URLを開くと、Google Sheetsは存在しないgidに対して**エラーを出さず先頭タブへ無言フォールバック**する(スクショで確認)。これに気づかず「gidが古い/パネルが作り直された」と誤って結論しかけたが、対象アプリ([[project_booth_exec_panel_percase]])の実装は**パネルを新規作成しない運用**(既存パネルは維持、削除ではなく非表示)なので、正しい原因はgid自体が最初から誤っていた/別シートを指していた可能性が高い。

**How to apply（追加）:**
6. WebFetchはGoogleの認証を持たないため、`docs.google.com`系URLは開けず終わる。**認証ありで直接検証する**には既存のDWD対応サービスアカウント(`tools/lib/drive-auth.mjs`の`getDriveToken({impersonate:***REDACTED***@orgiast.jp'})`、鍵は`Downloads/CLAUDE.md配布/aujust-sales-automation/.gcp/sheets-sa.json`)でトークンを取り、`GET https://sheets.googleapis.com/v4/spreadsheets/{id}?fields=sheets.properties(sheetId,title,index)`を叩けば全タブのgid↔タイトルが数百トークンで即座に分かる(534KB全文ダンプのDrive `read_file_content`より遥かに安い)
7. 取得した一覧にuserの貼ったgidが**存在しない**場合、「タブが再生成されて変わった」と決めつけず、まずそのアプリの実装が**タブを再生成する運用かどうか**をproject memoryで確認する。再生成しない運用なら、リンク自体の発行ミス/別スプレッドシートの可能性を優先して疑い、userに確認する
8. ブラウザ実機での「開けた」報告は、gidが無効でも先頭タブへフォールバックして一見正常に見えるため**証拠にならない**。URLバーに実際に表示されているgidをスクショ等で確認してから元のgidと突き合わせる
