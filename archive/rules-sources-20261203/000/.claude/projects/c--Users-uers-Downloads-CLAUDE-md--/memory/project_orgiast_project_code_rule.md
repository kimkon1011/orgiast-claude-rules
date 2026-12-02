---
name: project-orgiast-project-code-rule
description: オージャストのPJコード命名ルールと営業アプリでの採番実装。見積書/実施計画書/フォルダ名を触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: b5eebc8b-3391-4466-bf26-ca0a2e4a9cb9
  modified: 2026-08-31T15:43:28.524Z
---

## ルール（社内マニュアル `/30:業務マニュアル/プロジェクトコードとは`。growi-manual.mjs の p3877 / p1809）

**PJコード = 数字6文字 + アルファベット**
- 最初の2桁 = 年号（`26` = 2026年）
- 次の4桁 = **納品日（開催日）**の月日（`0401` = 4月1日）
- アルファベット = **お客様会社名の略文字**（SMS=サン・システム / NFD=NextForward / OR=販管費）
- 案件一覧（`14RC6og1ma_I3LGHwCVwswKArgHwCOPxWlPB3g8adaYY`）の **I列**に記載
- 学会は別ルール: 開催初日＋クライアント略＋開催回数＋学会名（「日本」を除く）単語2個の頭文字。例 `220603NXA70KR`
- 販管費は月初01固定で `200301OR`
- **月初/月末の日付（`0401` `0930` 等）は「納期未定でひとまず設定した」サインとマニュアルに明記**。
  ただし年間保守契約のように期首が納品日なら正当（サン・システムは前期 `250401SMS` / 今期 `260401SMS`）

**PJコードを直すときは3つを統一して直す**（マニュアル明記）: 実施計画書名 / 見積書名 / 案件フォルダ名（最上位）。
併せて見積書の **解説 B69「コード」** と **管理画面（正式）A2** も変える。

## 命名テンプレ（前期分の実物と1文字も違わないこと）
| 対象 | テンプレ |
|---|---|
| 見積書 | `御見積書 (${code}_${cust}様 _${title})` ← **半角**括弧 |
| 実施計画書 | `実施計画書（${code}_${cust}様 _${title}）` ← **全角**括弧 |
| PJフォルダ | `${code}(${cust}_${title})` ← `様` なし |
`title` は 解説!B64 の案件名（例「…ネーム作製料2026年4月～2027年3月まで」）。

## 実装（`aujust-sales-automation` / PR #90 / base は本番ブランチ `cost-opt-haiku`）
- `src/lib/project-code.ts` 採番・英字部抽出・新規顧客の候補生成
- `src/lib/project-code-naming.ts` 命名3種
- `src/lib/project-code-apply.ts` 既存案件へ適用
- `src/lib/estimate-sheet-fields.ts` 解説のラベル索引
- `scripts/apply-project-code.ts` CLI（既定 dry-run / `--apply` 後に read-back）

**略文字の決め方（kim 決定 2026-08-31）**: 既存顧客は案件一覧 I列から再利用（複数あれば最頻値）。
新規顧客はアプリ上で人が確定。**日本語のみの会社名では候補をでっち上げず空を返す**。

## 触る前に知るべき落とし穴
1. **解説シートのラベル列は2系統**。`A列ラベル→B列に値`（案件名/希望納期/コード/PJフォルダ名/PJフォルダID/商品カテゴリ/弊社担当/案件ルート）と
   **`B列ラベル→C列に値`**（**実施計画書 C37** / 御見積書 C10 / 御請求書 C16 / 顧客データベース C47）。
   A列だけ見ると `実施計画書` が「項目がありません」で落ちる。
2. **制作フォルダ（子）の名前は変えない。** `制作フォルダ（ {cust}様　{title}）` は zissi GAS が名前で探す。
3. **見積書の M/R/S 列19行以降に書かない。** `M18`/`R18`/`S18` の ArrayFormula が18〜1021行に展開。
   1セルでも書くと `#REF!` で全滅（[[project_mitsumori_kanri_gamen]]）。
4. **アプリは解説 C37 を更新しない** → 見積書在庫テンプレの C37 が古いままになる。
   2026-08-31 にサン・システム今期分が NextForward 民泊のURLを指していた事故があったが、
   **2026-09-01 に在庫10件を全件実測した結果は「実データ漏洩」ではなく「マスターテンプレ自身の
   解説!C37 に汎用テンプレURL(実施計画書（テンプレートver2）)が焼き込まれていて、GAS補充のたびに
   複製されている」だった**（10/10件が同一URL）。恒久対策の実装場所も特定済み:
   `src/lib/event-master-sheet.ts` `createEventProjectAssets` が `zissiUrl` 取得後に
   `writeEstimateSheetProjectInfo` を呼ぶが、この関数は C37 を一度も書いていない。ここに
   `zissiUrl` → 解説!C37(B列ラベル「実施計画書」) の書き込みを足せば今後の新規案件は汚染されなくなる
   （PR #90/#91 の feat/project-code とは無関係の既存コードのバグ、cost-opt-haiku に直接パッチ可）。
   実装は未着手。
5. `プロジェクトフォルダ_temp` は共有ドライブ直下の**テンプレ**。解説 B75 がこれを指していることがあるが**リネーム禁止**。

関連: [[project_aujust_sales_automation]] [[project_mitsumori_kanri_gamen]] [[feedback_aujust_vercel_main_clobbers_prod]]
