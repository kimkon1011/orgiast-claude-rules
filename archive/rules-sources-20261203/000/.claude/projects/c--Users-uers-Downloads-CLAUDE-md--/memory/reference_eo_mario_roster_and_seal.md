---
name: reference-eo-mario-roster-and-seal
description: EOマリオの名簿シート・割り勘シートの場所、オージャスト角印画像の場所、立替精算請求書シートの住所欄が22文字で切れる罠
metadata:
  node_type: memory
  type: reference
  originSessionId: c60c3e43-e82b-46a4-9c92-cf71da52a454
  modified: 2026-11-10T23:57:10.405Z
---

- マリオ名簿: 共有ドライブ「【最新】マリオ：アジェンダ202607～ 7期」(1D0RZtwPWKDtLjf4Y_0nHTCeqsPxS9CitVV-rm2RPuOA) の「名簿」タブ(gid 2074312460)。行3=No1。列 G=郵便番号 H=住所 X=カレンダー共有GMAIL。Sheets MCP で書き込み可（2026-11-10 実測）。「割り勘」タブもある。メンバー10名(2026-11): 飛渡・藤城・金・村上・福田・田中・米倉・七種・清水・森田。
- 名簿の住所は自己申告で古いことがある。2026-11-10 に公式サイト照合で Waris(米倉)移転・ウェルス(藤城)郵便番号誤り・アトムストーリー(村上)番地崩れを修正。請求前に公式サイトの会社概要と照合する（WebFetch系は拒否されがち→ curl で /company/ を読むと取れた）。TERASU・ホテルライクインテリアは公式サイト未発見。
- オージャスト角印（株式会社オージャスト之印）の画像: kim の Drive「社印.jpg」(0B4U7jwDkjHb_aXFnQVoyZ0hhVlU、2009年、白背景JPG)。`tools/drive-read.mjs --id <id> --out <path>` で取得可。
- 立替精算請求書シート（EO懇親会、1シート構成）: A6 住所は約22文字超で PDF 右端が切れる→A6=番地／A7=ビル名に分ける。A19 明細補足も約24文字で切れる。D11 は「（角印）」の文字プレースホルダで画像は入っていない。PDF は `drive-read.mjs --id <sheetId> --export application/pdf`。
- 関連: [[project-eo-mario-20261014-dunning]] [[feedback-payment-reminder-individual-dm]]
