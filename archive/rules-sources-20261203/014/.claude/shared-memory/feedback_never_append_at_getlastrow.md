---
name: never-append-at-getlastrow
description: シートへの追記を getLastRow()+1 にすると残骸1個で穴が空き、毎回下へ伸びる。キー列の最終行から数える
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9f99facd-a755-4db5-9429-d54f0f5a67eb
  modified: 2026-09-05T12:55:45.721Z
---

Google Sheets へ行を追記するとき **`sheet.getLastRow() + 1` を追記位置にしてはいけない**。`getLastRow()` は「何らかの値が入っている最終行」なので、**データとしては空でも1セルに残骸があるとその下に追記され、上に穴が空く。穴は二度と埋まらず、追記のたび下へ伸び続ける**。

正しくは「**そのシートの主キー列（ID列など）が入っている最終行 + 1**」から数える。

```js
// NG
sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, N).setValues(rows);
// OK
var appendStart = _lastRowWithId(sheet) + 1;   // A列だけを見る
sheet.getRange(appendStart, 1, rows.length, N).setValues(rows);
```

**Why**: 2026-09-03、ブース制作アプリのタスク台帳で `getLastRow()` が 1132 なのに **2〜1001 行が空**、実データは 1002 行目からという状態になっていた。kim には「リンクを開くと空っぽ」という別の症状として現れた。掃除処理は入っていたが**チェックボックス列(1列)しか `clearContent` していなかった**ため、日時列・キー列の残骸で `getLastRow` が縮まず効いていなかった。

**How to apply**:
- 追記位置はキー列基準。追記後のチェックボックス/入力規則の開始行も `getLastRow` から逆算せず、その `appendStart` を使い回す
- 空行掃除は**全列**を `clearContent`。1列だけでは `getLastRow` は縮まない
- 追記後は書いた範囲のキー列を読み戻して一致を検証する（`setValues` は silent ignore されうる）
- 既に空白域ができたシートは、キー列が空の行だけを**連続区間にまとめて `deleteRows`**（1行ずつ消すと GAS 6分に当たる）。削除前後でデータ行数が減っていたら中断する安全弁を必ず入れる
- **行を詰めたら、その行番号を指しているリンクを作り直す** [[sheet-link-needs-row-anchor]]
