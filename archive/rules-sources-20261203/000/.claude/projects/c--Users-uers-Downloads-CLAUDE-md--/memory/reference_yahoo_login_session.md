---
name: reference-yahoo-login-session
description: Yahoo! JAPAN ID(kimkon1011)のログイン済みブラウザプロファイルの場所と、他の相談で Yahoo の中身を見るときの使い方
metadata:
  node_type: memory
  type: reference
  originSessionId: 60f093c0-713b-40e9-936e-d374caa004ed
  modified: 2026-10-09T05:15:50.385Z
---

Yahoo の中身（マイオク・落札履歴・ウォッチリスト等、ログインが要るページ）を見る相談では、kim PC の
`c:\Users\uers\Downloads\CLAUDE.md配布\yahoo-auction-sniper\user-data\` のログイン済みプロファイルを使う。
kim に「ログインして見て」と頼まない。

- 開き方: 同フォルダで `launchContext({headless:true})` → `ensureAuth(page)`（lib.mjs。再認証画面なら DPAPI 保存パスワードで自動通過）→ 目的ページへ。スクリプトは scratchpad ではなく同フォルダに `_tmp-*.mjs` で置いて実行後に削除（node_modules 解決のため）。読み取りのみ。入札・購入操作はしない。
- 使えない時: 自動入札の実行中（終了の数分前）はプロファイルがロックされる → 終了後に開く。ensureAuth が false（SMS 等）なら Discord 通知の手順で kim に再ログインを頼む。
- **Yahoo!メール（kimkon1011@yahoo.co.jp）も同じプロファイルで読める**（2026-10-09 実測: `https://mail.yahoo.co.jp/u/pc/f/` が再認証なしで開き、個人フォルダー「アーカイブ」(自動振り分け先・9999+件) まで表示）。メールは再認証の対象外だった。送信・削除・既読化はしない。
- この PC だけ。他 PC・他アカウントからは不可。
- ログイン不要のページ（検索・落札相場）は匿名ブラウザで足りる（scout.mjs の方式）。

経緯は [[project-yahoo-auction-sniper]]。
