---
name: feedback-case-deliverables-go-into-jisshikeikaku-sheet
description: 案件の成果物（リスト・調査結果・候補表など）は新規ファイルを作らず、その案件の実施計画書スプレッドシート内に新しいシートタブとして作る。kim の返答もそこに書き込む
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8ef840b8-52b4-460b-910c-dcb1fe8ff92b
  modified: 2026-09-22T04:12:48.393Z
---

案件に関する成果物（打診先リスト、候補表、調査結果、比較表など）は**独立した新規ファイルを作らず、その案件の実施計画書スプレッドシート内に新しいシートタブとして作る**（kim 2026-09-22 厳命・全PC共通の汎用ルール）。

**Why:** kim は回答・判断をそのシートに直接書き込む運用をしている。成果物が別ファイルに散ると、案件情報の正本が実施計画書から離れ、kim が複数ファイルを行き来する手間が発生する。実施計画書は案件の正本であり、そこに集約されていれば制作ディレクター・アシスタントも同じ場所を見れば済む。

**How to apply:**
- 案件成果物を出すときは Drive に新規スプレッドシートを作らない。実施計画書の spreadsheetId に対して `addSheet` でタブを足す。
- Drive MCP コネクタではタブ追加ができない。Sheets API を直接叩く:
  - トークン: `file:///C:/Users/uers/orgiast-main/tools/lib/drive-auth.mjs` の `getDriveToken({ scope: 'https://www.googleapis.com/auth/spreadsheets' })`
  - `POST https://sheets.googleapis.com/v4/spreadsheets/{id}:batchUpdate` の `addSheet` → `PUT .../values/'タブ名'!A1?valueInputOption=USER_ENTERED`
  - 同名タブがあれば addSheet をスキップして上書き（冪等）
  - 書き込み後は必ず values 取得で read-back verify（[[verify-readback-after-write]]）
- スクリプトは scratchpad にファイル化して `node <file>` で実行（[[feedback-classifier-coexistence-bash-rules]]）。Windows では import の絶対パスに `file:///` を付けないと ERR_UNSUPPORTED_ESM_URL_SCHEME になる。
- kim に渡す URL は `docs.google.com/a/orgiast.jp/spreadsheets/d/{ID}/edit#gid={gid}` 形式で、gid まで付けて該当タブが直接開くようにする。
- タブ名は内容が一目で分かる短い日本語（例: 「音響打診先」）。
- 成果物の末尾に案件条件（日時・会場・規模・予算・先方担当）を併記しておくと、シート単体で判断できる。

関連: [[feedback-minimize-user-work-absolute]] / [[feedback-file-reference-always-link]]
