---
name: reference-warehouse-work-request-sheet
description: 倉庫作業依頼（Googleフォーム回答シート 1ILoIh-…）の列構成と、Claude が API で依頼を書き込むときの落とし穴（append が1047行目に飛ぶ）
metadata:
  node_type: memory
  type: reference
  originSessionId: 702a0e46-4a07-47e1-8526-ced2c1ab1749
  modified: 2026-10-26T07:44:44.360Z
---

倉庫作業依頼 = Google フォームの回答シート `1ILoIh-oBPz-SfAjCRAR_K2aNXWHTJyZ0roqkXyzb8mU`、タブ「フォームの回答 1」(gid=744118417)。倉庫スタッフ（澤田武ほか）はここを見て対応し、回答は「倉庫とのやりとり/進捗状況」列に書く。

列 A〜I: タイムスタンプ / メールアドレス / 依頼内容 / クライアント名 / 締切日 / 担当者 / アイテムリストのアドレス / 備考 / 種別（「作業依頼」）。依頼内容は「備品コード：／アイテム名：／依頼内容：」の3行形式が慣例。

**書き込みの落とし穴（2026-10-08 実測）**: Sheets API の `values:append` は、943〜1046行目が空なのに **1047行目** に入った（他列の数式でテーブル範囲が伸びているため）。倉庫から見えず、次のフォーム回答とも離れる。→ append は使わず、`sheet-read.mjs --gid 744118417` で A列の最終データ行を確かめ、その次の行に `values.update(PUT)` で書き、読み戻して確認する。書き込みは DWD（kim impersonate、scope spreadsheets）。

**返事の自動監視（2026-10-21 追加）**: `~/.claude/tools/warehouse-reply-watch.mjs` が
`~/.claude/warehouse-reply-watch.json` の `watches[].row` を毎時読み、J列に新しい返事が付いたら kim へ Discord DM する
（タスク `ClaudeWarehouseReplyWatch`、run-hidden.vbs 経由、ログ `~/.claude/logs/warehouse-reply-watch.log`）。
監視対象の追加は state の `watches` に `{row,label,lastReply:""}` を足すだけ。同じ返事は再送しない。

**発送依頼の書式（2026-10-20 実測・直近行の慣例）**: 依頼内容に「発送依頼です」→ 品目ごとに `備品コード：／品名：／個数：（倉庫・棚番）` → 送り状種類／郵便番号／住所／建物名／受取人企業名／受取人お名前／受取人電話番号 → その他希望（発送前に送り状と中身の写真を送る、等）。品目の棚番・在庫は備品管理表 `1QCW86DIri6nryqheFKw8Cr6e9Ce0YRV6FvFFW0zqBnc`「備品在庫管理表」(行3ヘッダ、C=コード D=品名 E=在庫 I=出荷状況 L=倉庫 M=棚番) から引く。全4200行はサブエージェントに500行刻みで読ませる。
大阪事務所宛の正本（Growi p2791）: 〒537-0001 大阪府大阪市東成区深江北2-15-24 東邦ハイツ212（212CAFE）／株式会社オージャスト 岡崎／06-6977-5204。
Sheets MCP の `update_values` でも直接書ける（2026-10-20、957行目に PUT→read-back 成功）。

関連: [[verify-large-google-sheets-read-truncates]] [[reference_orgiast_owned_pa_gear]]
