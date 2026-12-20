---
name: reference-netprint-seven-upload
description: セブンイレブン ネットプリント(printing.ne.jp)へPDFを自動登録し予約番号を取る手順。ログイン情報はマニュアルp1964から都度読む
metadata:
  node_type: memory
  type: reference
  originSessionId: b44e571d-19cf-4376-a6d2-5553868c3bb7
  modified: 2026-11-24T13:24:04.952Z
---

kim に「ネットプリントにアップしてコードを」と頼まれたら Claude が自動で登録できる（2026-10-13 実測成功：A3カラー1枚、予約番号 R4QT3LH9）。

- ログイン情報の正本 = 社内マニュアル「コンビニで文書プリント」（ページ番号は変わる。2026-11-24 時点 p2130、旧 p1964 は別ページになっていた。必ず `node tools/growi-manual.mjs search "コンビニで文書プリント"` で番号を引いてから get。セブン=printing.ne.jp、ローソン/ファミマ=networkprint.ne.jp で別アカウント）。**スクリプトにもメモにも ID/パスを書かず、毎回マニュアルから正規表現で読む**
- 画面: ログイン `https://www.printing.ne.jp/usr/web/NPCM0010.seam`（入力 `#NPCM0010:userIdOrMailads-txt` / `#NPCM0010:password-pwd`、押すのは見えている `button#login`。`input[type=submit]` は非表示でクリック不可）→ 一覧で `#create-document`（普通紙）→ `#upload-document` に setInputFiles → 用紙 `yus-size-0..3`=A4/A3/B4/B5、色 `iro-cl-0/1/2`=プリント時選択/カラー/白黒 → `#update-btn`
- **🔴 予約番号は必ず「数字のみ」で発行する（kim 2026-10-13 指示）**。登録画面の予約番号の種類ラジオ `name=yyk-type-cl`（既定は英数字8桁）から、**ラベルに「数字」を含む方を、ラベル文字で特定してクリックする**（id の番号で決め打ちしない）。登録前に checked をログに出し、数字のみが選ばれていることを確認してから `#update-btn`。理由: 英数字だと 0/O・1/I の打ち間違いが起きる（2026-10-13 は英数字 R4QT3LH9 で発行してしまった）
- 登録直後は「受付中」で番号なし。数秒〜十数秒後に一覧の行に8桁英数字の予約番号が出る（`#reload` で再読込）
- playwright-core は `meditation-broadcaster/node_modules` 流用＋`channel:'chrome'`、headless で通る
- **このアカウントはスタッフがイベント運営マニュアル等を登録して使っている（2026-10時点12件）。既存ファイルは削除・変更しない**。有効期限は登録から30日
- 使い捨てスクリプトの雛形はセッション b44e571d の scratchpad（netprint-upload.mjs / netprint-status.mjs）。再利用時は同じ構造で書き直せばよい

関連: [[feedback-search-manual-before-asking]]
