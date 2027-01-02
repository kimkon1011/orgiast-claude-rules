---
name: where-bought
description: kim が買った商品の購入先（どのショップ・いつ・いくら・注文番号）を探す。「どこで買ったかな」「どこで買った」「どこで注文した」「購入先」「買ったお店」「注文履歴を探して」「○○いつ買った」など、購入した商品の出どころを聞かれたら必ずこのスキルを使う。kim に「メールを探して」と頼まない。
---

# 購入先の探し方（kim 2026-10-09 指定）

kim は購入先をよく見失う。注文・発送メールは次の3つの受信箱のどこかに必ず来ている。**この順に Claude が探し、見つからなければ Google Drive** も探す。kim に検索を頼まない。

## 探す順番
1. **Yahoo!メール（kimkon1011@yahoo.co.jp・個人の買い物が多い）** — 自動振り分けの「アーカイブ」フォルダーも含め全フォルダーが対象
   ```
   node "C:/Users/uers/Downloads/CLAUDE.md配布/yahoo-auction-sniper/yahoo-mail-search.mjs" --query "<商品名やキーワード>" --max 20
   node "C:/Users/uers/Downloads/CLAUDE.md配布/yahoo-auction-sniper/yahoo-mail-search.mjs" --query "<同じ語>" --open <N>   # N件目の本文（金額・注文番号の確認）
   ```
   - 終了コード 2（NOT_LOGGED_IN）なら、kim にはデスクトップ「ヤフオク再ログイン（ダブルクリック）」1回だけを頼み、2→3 の検索は先に進める
   - ヤフオク自動入札の実行中（終了数分前）はプロファイルがロックされる → 数分後に再実行
2. **kim@orgiast.jp（Gmail）**
   ```
   node "C:/Users/uers/orgiast-main/tools/gmail-search.mjs" --user kim@orgiast.jp --query "<Gmail検索式>" --max 20 [--body]
   ```
3. **seisaku-team@orgiast.jp（Gmail・会社の資材購入）**
   ```
   node "C:/Users/uers/orgiast-main/tools/gmail-search.mjs" --user seisaku-team@orgiast.jp --query "<Gmail検索式>" --max 20 [--body]
   ```
4. **Google Drive**（3つとも無い時だけ）— Drive MCP `search_files` で商品名・型番・「領収書」「請求書」「納品書」を検索

3つの受信箱はどれも読み取り専用で扱う（送信・削除・移動・アーカイブはしない。Yahoo の `--open` だけは既読になる）。

## 検索語のコツ
- まず商品名・型番・ブランド。当たらなければ「<商品名> 注文」「<商品名> 発送」、さらに一般名（例: 「プロジェクター」）に広げる
- 注文メールの定番語: ご注文 / 注文確認 / 注文内容 / 発送 / 出荷 / 領収書 / お買い上げ / 購入
- Gmail は `newer_than:180d`、`from:(amazon OR rakuten OR monotaro OR askul)` などで絞れる
- 同じ商品を複数回買っていれば、全部並べて最新を先頭にする

## 返し方（チャットに）
- **購入先（ショップ名・モール名）／購入日／金額（分かれば）／注文番号／どの受信箱で見つけたか**
- 該当メールへのリンク: Gmail は `https://mail.google.com/mail/u/<アドレス>/#all/<threadId>`（**<アドレス> のアカウントで開く**と併記）。Yahoo!メールは「Yahoo!メール（kimkon1011）のアーカイブ／件名『…』」と書く
- 見つからなければ、どの受信箱をどの語で探したかを1行ずつ書く（「無かった」の根拠）
