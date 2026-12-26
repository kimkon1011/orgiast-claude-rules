---
name: feedback-line-url-autolink-and-gate-literal-paths
description: LINE(Beeper)送信文の URL の直後に全角括弧や日本語を続けるとリンクが文字ごと壊れる。送信ゲートは $変数入りのパスを読めず汎用 block になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-20T10:58:39.045Z
---

2026-11-20 エイト様 LINE（260430EIG）で起きたこと:
- 「ランディングページ（https://8sp.jp/food）のURLも…」と送ったら、自動リンクが「https://8sp.jp/food）のURLも載せ…」まで1つのリンクにして、開けないURLになった。
- beeper-send を `--body-file $S/…` のようにシェル変数で渡すと、mail-send-approval-gate がファイルを読めず「本文の全文をチャットに表示し…（組織指示11）」の汎用 block を返した。

**Why:** 相手が押すリンクが壊れると、受け手の手間が増える。ゲートの汎用エラーは原因が見えず、時間を失う。
**How to apply:**
- 社外向けの文面では、URL を行末に置くか、URL の前後に半角スペースか改行を入れる。URL の直後に「）」や日本語を続けない。
- 送信系コマンド（beeper-send・gmail-draft --send）のパスは、展開済みの文字どおりの絶対パスで書く。receipt なども `$(…)` で受けず、1コマンドずつ実行する。
- beeper-send の exit 3（uncertain）は、listMessages で読み戻し、実際に届いていれば reply-queue の mark-uncertain → reconcile --message-id で送信済みにする。
