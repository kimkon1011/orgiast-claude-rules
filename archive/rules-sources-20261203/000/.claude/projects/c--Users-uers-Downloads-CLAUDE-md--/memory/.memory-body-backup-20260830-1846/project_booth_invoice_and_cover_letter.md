---
name: project_booth_invoice_and_cover_letter
description: ブース制作アプリ 貼付欄→見積/請求書/送付文の自動生成 (2026-08-30 実装・C0039で本番検証)。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 8c73279f-71e5-4f93-8e9a-fe3efdb4e6b6
  modified: 2026-08-30T07:35:37.829Z
---

kim 依頼（2026-08-30）=「お客様からの文章や口頭指示で見積書・請求書を作り、送付文まで作る。今もあるはずだが使い方が分からないので分かりやすく」。
実装 Codex / 仕様・レビュー・本番検証は監督。

## kim が決めた仕様（変更しない）
1. **入力口は案件パネル下部の貼付欄**（`📎議事録` 欄の下）。貼って ▶ を押すだけ。口頭指示は音声入力でテキスト化して貼る前提。
2. **請求書は Sheet 作成 + PDF 化まで自動**。送信は人が確認してから。
3. **送付文はシートに文章 + Drive のファイル URL**。Gmail 下書きは**作らない**。

## 追加したもの
- 貼付欄: `Panel_rebuildCasePanel` が `📝 お客様の文章・口頭メモをここに貼る` 見出し + 入力セルを描く。
  読み出しは `src/PanelInput.js` の `PanelInput_read`（**行番号でなく見出しの prefix 探索**）。実行後もクリアしない。
- `Phase_FromText_generate(caseId)` — 貼付欄を読み、Claude に estimate/invoice/coverLetter を判定させる。
  **判断できない時は estimate を既定にせず聞き返す**。複数生成は 1 本目インライン + 残りはコマンドキューへ（6分制限）。
- `Phase_Invoice_generate(caseId, pastedText)` — テンプレ `1bNVo9IEynOaOp7H92PQJbXAOEVq6tSa7h3UvaMEQxDA`
  （`請求書テンプレート_株式会社オージャスト`、インボイス対応・登録番号 T9120001143926、owner nishi@）。
- `Phase_CoverLetter_generate(caseId, pastedText)` — 実施計画書の `Claude_送付文` シートに追記。
- `src/DocExport.js` の `Doc_exportPdf(fileId, name, folder, {gid})`。

## 請求書テンプレートの実レイアウト（xlsx 実測）
**4シート構成**（`請求書（インボイス対応）` / `請求書` / `記入ガイド (1)` / `記入ガイド`）。
→ **複製後に明細見出しのあるシート以外を削除**しないと、記入ガイドまで PDF に入って客先に出る。

- `A3`(A3:C3)=宛名 / `A4`(A4:C4)=担当者 / `D3`(D3:G3)=`請求書番号：` / `D4`(D4:G4)=`発行日：`
- `D5`〜`D11`=自社情報・登録番号・代表者・角印 → **触らない**
- `D15`=`=G32`（ご請求金額）
- **行17=明細見出し**: `A17=品目` `D17=数量` `E17=単価` `F17=税率` `G17=金額`
- **明細は行18〜27 の 10 行だけ**。`G18:G27` = `=IF(OR(E..="",F..=""),"",D..*E..)`
  → 11 行目以降を書くと `A28`【お振込先】を破壊し、かつ `SUMIF($F$18:$F$27,...)` の範囲外で**合計に入らない**。
  行数はテンプレの数式が続く行数から算出し、超過分は書かずに警告を出す。
- `A30`(A30:D30)=`【お支払期限】` / `E28`〜`G32`=集計数式（`G32`=合計税込）

## 🔴 セル探索の鉄則
**伏字（`○`）を照合キーにしない**。テンプレは **U+25CB**、うっかり書くと **U+25EF** で黙って外れる
（実際に外れて宛名が伏字のまま PDF になった）。詳細と再発防止は
[[feedback_placeholder_glyph_lookup_breaks_silently]]。
`請求書番号` を含むセルの row を起点に、**宛名=同row の 1 列目 / 担当者=row+1 の 1 列目**で引く。
数式セルには書かない（`getFormulas()` で確認）。合計は `合計`+`税込` を含むラベルの右の数値セルを読む（`G32` 決め打ち禁止）。

## 既定値（伏字を客先に出さないため）
- 宛名: `data.recipient || c.clientName`
- 発行日: `data.issueDate || 実行日`
- 請求書番号: 無ければ `請求書番号：` だけ（`◯◯◯` を残さない）。**自動採番はしない**
- 担当者: `recipientContact` or `ご担当者様`

## C0039（医療法人阡周会様）での本番検証結果（2026-08-30）
パネル ▶ → ジョブキュー経由で実行し、生成物を開いて実データで確認:
宛名`医療法人阡周会` / 担当者`事務長 河野　様` / `発行日：2026年8月30日` / `請求書番号：` /
`【お支払期限】　2026年11月30日` / 明細 ¥636,000 / 合計 ¥699,600 / **PDF 1ページ**。
送付文は種別`請求送付`・件名・本文・添付2件（リンク付き）まで出た。
**検証で作った請求書4ファイルは trash 済み、貼付欄も空に戻した。** `Claude_送付文` にテスト行が1行残っている。

## 未了 / 申し送り
- `Claude_送付文` の `ファイルURL` 列は**ファイル名を表示してリンクを埋める**形。kim の指定は「URL」なので、
  URL 文字列そのものを出すか要確認（未確認のまま）。
- `第21期 請求書発行管理` への追記は**やっていない**（kim 未承認の共有台帳）。請求書番号の採番規則も未確定。
- `Phase_FromText` の**複数書類キュー分割は未検証**（単一書類の経路のみ実測）。
- パネル反映は `Panel_rebuildAllCasePanels` が 1 回 2 枚（約42秒/枚）。全 8 枚には 4 回必要。
- このリポジトリは **`src/Phase_CostProfit.js` 一式が未コミット**のまま（今回とは別件・触っていない）。

関連: [[project_booth_production_app]] [[project_booth_cost_profit_ledger]] [[project_booth_exec_panel_percase]]
[[project_mitsumori_kanri_gamen]] [[feedback_codex_tests_can_hide_broken_feature]]
