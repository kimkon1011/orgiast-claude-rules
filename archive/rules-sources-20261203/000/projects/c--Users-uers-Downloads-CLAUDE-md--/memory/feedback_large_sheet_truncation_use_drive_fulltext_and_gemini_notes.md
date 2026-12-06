---
name: feedback_large_sheet_truncation_use_drive_fulltext_and_gemini_notes
description: 巨大な議事録タブ入りスプレッドシートはread_file_contentで途中までしか読めない。見つからない時はDrive fullText検索とGemini自動議事録ドキュメントを使う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a43f5a51-b72e-4925-b80c-4db6b639732f
  modified: 2026-09-08T13:04:29.940Z
---

read_file_content は9MB超・複数タブのGoogle Sheetsで、後方のタブ(例:数千行に育った「議事録」タブ)まで読み切れず「見つからなかった」と誤報することがある。

**実例**: グリーンエナジー案件の実施計画書(9.6MB)で「お客様がハイチェア何脚と言ったか」を biz-reader に調べさせたところ「見つからなかった」と報告された。実際は同じファイルの「議事録」タブの2000行超の位置に該当の会話が貼り付けられていた(userがスマホのシート内検索スクショで指摘して発覚)。read_file_content はこの深さまで届いていなかった。

**Why**: read_file_content/download_file_content は大きいファイルで内容が不完全になりうるとツール説明に明記されている。巨大な多タブSheetsは「前のタブしか読めていない」ケースがあり、エージェントは沈黙のまま「不在」と誤判定する([[feedback_unknown_is_not_absent]]系の失敗と同型)。

**How to apply**: 特定の発言・決定事項をSheets/Docsの巨大ファイルから探して見つからない時は、すぐに「不在」と結論せず次を試す。
1. Drive `search_files` で `fullText contains '<固有名詞>' and fullText contains '<キーワード>'` のように、話者名や専門用語など一意性の高い語の組み合わせで全文検索する(该当ファイルが直接ヒットする)。
2. この組織はGoogle Meet + Gemini自動議事録を併用しており、会議ごとに `gemini-notes@google.com` 作成の個別Docsが同じDriveフォルダに残る。決定事項(決定事項/次のステップ)が簡潔にまとまっており、生の文字起こしや巨大タスク管理シートより先に検索・確認する方が速く確実。
3. Tactiq/tldvの文字起こしツールは「顧客が同席した回」と「社内定例」が別会議として存在するので、参加者名(ドメインがcompanyのメール vs 個人gmail等)で顧客同席回かどうかを見分けてから探す。

[[feedback_unknown_is_not_absent]] [[feedback_never_assert_nonexistence_from_search]]
