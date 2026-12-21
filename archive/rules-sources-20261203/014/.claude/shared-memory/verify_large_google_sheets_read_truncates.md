---
name: verify-large-google-sheets-read-truncates
description: 巨大Googleスプレッドシートは read_file_content が先頭シートしか返さず「データが無い」と誤診する。xlsxフル出力→unzip→sheet*.xml 直読みが正解
metadata:
  node_type: memory
  type: feedback
  originSessionId: 009374eb-9aab-45ad-bffc-690a68519d6e
  modified: 2026-10-07T05:54:25.590Z
---

Drive MCP の `read_file_content` は**大きなスプレッドシートで一部シートしか返さない**。2026-09-18、クラフトフィックス案件の見積書で「出展料」がヒット0件になり、4つのサブエージェントが連続で「データ自体が存在しない」と誤診した。実際は「解説」シートだけが返っており、目的の「管理画面（正式）」シートは返っていなかった。

**Why**: 返却テキストが数十万字で打ち切られるのではなく、**シート単位で欠落する**。しかも自然終了に見えるので切り詰めと気づけない。`download_file_content` の xlsx エクスポートも 8MB 超で `File too large for export`、CSV エクスポートは**先頭シートのみ**で gid 指定不可。

**How to apply**:
- キーワードが0件でも「存在しない」と結論しない。**まずシート名の一覧を取り、目的のシートが返却に含まれているかを確認する**
- 正解手順: `download_file_content` に `exportMimeType: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` を指定して xlsx をフル取得 → base64デコード → unzip → `xl/worksheets/sheet2.xml` と `xl/sharedStrings.xml` を直接パースする（SheetJS 不要）
- **既知の正解値を1つ用意して手法を検証する**。今回は BWJ名古屋の出展料 615,600 が同手法で一致したので初めて他2件の数字を信用できた
- 巨大ファイルでは「実施計画書の原価入力表は空テンプレート、実額は案件ごとの**見積書**ファイルにある」のように、そもそも別ファイルを見ている可能性も疑う

**再発（2026-10-07、パーソルクロステクノロジー 261019MNW 実施計画書 8MB）**: アイテムリストタブ(gid=2063065996)に「3902 テレビモニタースタンド 32〜55インチ 耐荷重25KG」「87 モニター M61使用希望 55インチ」が載っていたのに、サブエージェントが先頭タブ「Claude_アイテムリスト提案」だけを読み、搬入出計画書の古い注記「本表アイテムリスト未作成」を根拠に「未作成」と断定。監督(Claude)もそれを検証せず kim に「まだ作られていません」と伝えた。kim のスクショで発覚。
- 原因①: この memory はあったが**サブエージェントには届かない**（memory はメインにしか読み込まれず、委譲プロンプトにも書かなかった）
- 原因②: 8MB 超で xlsx 手順も使えず、代替経路が無かった
- 原因③: 他資料の**注記（伝聞）を、対象の直接読取より優先**して不在を断定した
- **対策（機械化）**: `node "C:\Users\uers\orgiast-main\tools\sheet-read.mjs" <id|URL> --tabs / --gid / --tab / --grep`（Sheets API v4 + DWD、全タブ・サイズ無関係）。Drive MCP で Sheets を読むと PreToolUse hook `sheets-first-tab-warn` が警告を注入（サブエージェントにも効く）
- **委譲時**: スプレッドシートを読ませる Agent プロンプトには「sheet-read.mjs --tabs で全タブ一覧を取ってから読む」と必ず書く。「無い／未作成」報告は、監督が `--tabs` で裏取りするまで kim に伝えない

関連: [[project-craftfix-offset-ledger]] [[gas-gmail-attachment-via-dwd]]
