---
name: feedback-drive-search-paginate-and-all-same-name-folders
description: Drive MCP search_files は1ページ5件。nextPageToken を最後まで追い、同名フォルダ(別オーナー/共有アイテム)を全部開くまで「Driveに無い」と言わない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9e9b6779-e394-4413-a9bd-37261574140d
  modified: 2026-10-22T15:16:47.253Z
---

Drive MCP の `search_files` は1ページあたり約5件しか返さない。`title contains 'トヨエース'` の1ページ目には、トヨエースの車検証PDFが入っていなかった（2026-10-23 実測）。さらに「トヨエース」という名前のフォルダは、所有者別に3つあった（kim / cr / seisaku-team）。サブエージェントは kim 所有のフォルダだけを開き、cr@orgiast.jp 所有の「共有アイテム>倉庫関連>トヨエース」にあった車検証を取りこぼして、「Driveに無い」と報告した（2026-10-20）。

**Why:** 打ち切られた検索結果を「存在しない」と読み違えると、kim が手で探す羽目になり、判断（免許で運転できるか）も保留のままになる。[[feedback_server_may_ignore_your_limit_param]] と同じ失敗の型。

**How to apply:**
- 「無い」と結論する前に、次をすべて行う。
  - `nextPageToken` が空になるまでページをめくる
  - 同名フォルダを全部 `parentId =` で一覧する（`sharedWithMe` や別オーナーのものも含む）
  - PDFの本文には車名が「トヨタ」としか書かれないことがある。全文検索の語に頼らず、タイトルとフォルダで探す
- サブエージェントに Drive 探索を頼むときは、上の条件を指示文に明記する。
