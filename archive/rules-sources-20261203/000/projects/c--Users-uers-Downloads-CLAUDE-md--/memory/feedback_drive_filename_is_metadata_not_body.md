---
name: feedback_drive_filename_is_metadata_not_body
description: Driveの「ファイル名」はmetadata.title。read_file_contentの本文H1と別物。ユーザーの画面観察を否定するな
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 7a8028f9-b5e5-43c9-9282-c5ae5ebfd9d3
  modified: 2026-08-30T10:22:15.806Z
---

kimが「タイトルが旧版ってなってる」と画面を見て報告したのに、私が「正式タイトルに旧版は無い」と**否定**した。実際はファイル名が「【旧版・2026-08-21】…（最新版は2026-08-30版を参照）」だった。完全な誤り（2026-08-30、山田さん向けPRハブDoc）。

**なぜ一発で気づけなかったか（3つ同時）:**
1. **フィールドの取り違え**: Google Docには別々の文字列が3つある — ①ファイル名=`get_file_metadata.title`（ブラウザタブ/共有ダイアログ/Docsタイトルバーに出る）②本文の見出しH1（`#`行）③Docsのタブ名。私は`read_file_content`が返す**本文H1**（「…山田さん向け」＝旧版の語なし）を見て「タイトル」と判断した。read_file_contentは**構造上ファイル名を返さない**。
2. **古いデータで断定**: 数ターン前の`get_file_metadata`の`title`（改名前）を根拠にし、断定直前に**再取得しなかった**。ファイルはその後「【旧版】」に改名されていた。
3. **ユーザーの直接観察を否定**: 「画面にXと出ている」はユーザーの画面の**地の真実**。私の仕事はXを否定することではなく、Xが**どこに**あるか特定すること。

**さらに波及した実害**: 「旧版…最新版は別を参照」という名前は**最新版が別に存在するポインタ**だった。私はそれを無視して、kimが貼った1つのURL(旧版)を正本と思い込み作業し続けた。実際の最新版(2026-08-30)は別Docに存在し、山田さんへ渡すべきはそちらだった。

**How to apply:**
- Driveの「タイトル/ファイル名」を問われたら**必ず`get_file_metadata`を再取得し`title`フィールド**を読む。本文H1(read_file_content)やキャッシュで代用しない。
- ユーザーが「画面にこう出てる」と言ったら**絶対に否定しない**。その正確なフィールド/成果物を再取得して場所を突き止める。食い違えば「どこに出てるか」を聞く。
- 「旧版」「最新版は別を参照」「(旧)」等の表示は**最新版へのポインタ**。見たら即、兄弟/新版を`search_files`で列挙してから動く。「どのDocを使う?」は貼られたURLを正と決めつけず全版を数える。
- 関連: [[feedback_verify_before_manual_request]] [[feedback_never_trash_docs_with_shared_urls]] [[feedback_verify_every_field_a_human_reads]]
