---
count: 2
name: feedback-drive-fulltext-stale-for-gas
description: Drive MCPのfullText検索はApps Scriptプロジェクトの中身に対しては更新が非常に遅い(数日単位)ため、GAS編集直後の読み戻し検証には使えない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 16aa54ce-ff8f-40c1-a69a-b4bfdf87613b
  modified: 2026-09-24T08:09:45.744Z
---

Drive MCPの`search_files`で`mimeType = 'application/vnd.google-apps.script' and fullText contains '...'`を使い、GASコード編集直後にread-back検証しようとしても、**保存直後の内容が反映されない**。実測(2026-09-24、Discord通知システムのコード.gs): `modifiedTime`は保存直後の新しいタイムスタンプに更新されるのに、`fullText`は数世代前(退職者名を含む更新前のバージョン)の内容にしかヒットしなかった。少し待って再検索しても変化なし。

**Why:** Google DriveのfullText検索インデックスは、Docs/Sheetsのような一次ファイル種別と違い、Apps Scriptのソースコード本文に対しては即時反映されない(おそらく低頻度クロールのみ)。数分の待機では解消しない。

**How to apply:** GAS（`.gs`）の中身をClaude側で編集直後に検証したい場合、`fullText contains`によるDrive検索を根拠にしない。信頼できる根拠は: (1) `get_file_metadata`/`search_files`の`modifiedTime`が編集直後の時刻に更新されていること（保存の事実は確認できる）、(2) 貼り替え前にClaude自身がコード全文を目視レビュー＋`node --check`等で構文検証しておくこと、(3) 可能なら対象関数を実際に実行してもらいログや副作用（Discord投稿など）で確認すること。fullTextが古いままでも「失敗」と早合点しない。関連: [[feedback-html-doc-verification]]

## 索引の要約
- Drive fullText検索はGASコード編集直後の反映が数日単位で遅れるため、read-back検証の根拠にしない