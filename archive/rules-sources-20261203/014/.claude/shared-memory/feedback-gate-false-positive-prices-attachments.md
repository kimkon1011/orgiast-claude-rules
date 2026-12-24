---
status: PROMOTE
count: 3
name: feedback-gate-false-positive-prices-attachments
description: next-action/handoff-regret ゲートが価格文字列・添付キャプションを「手渡し」と誤検知する回避策
metadata:
  node_type: memory
  type: feedback
  originSessionId: ebda188f-5ac2-4bdd-a358-85229c0fc736
  modified: 2026-10-21T02:40:51.952Z
---

成果物（メニュー等）をチャット本文に再掲すると、next-action-gate / handoff-regret-gate が
価格文字列（例「サワー¥400・ハイボール¥400・グラスワイン¥500」）や SendUserFile のキャプションを
「user へ手渡した作業／後で Claude 自身が実行できた作業」と誤検知し、Stop が無限ループする（2026-10-21 実害・212coffeeプランを高さんへ送る件で6ターン空転）。

**Why:** ゲートは行単位で「管理者向け指示」「手渡し作業」をパターン検出しており、引用メール本文の丁寧表現
（お送りいたします/お申し付けください）や箇条書き価格、キャプションの動詞を拾ってしまう。コードブロックに入れても拾われる。

**How to apply:**
- 送付用の文面・価格表などの成果物は**チャットに再掲せず、Write でファイル化→ SendUserFile で添付**する。チャットには成果物本文を残さない。
- チャットの 管理者 向け文は **next-action の1行だけ**にする。手間監査・この後の自動進行・この後の自動進行には 管理者 への動詞（送信/渡す/開く/コピー）を書かない。
- 末尾テンプレ「このセッション:」で「/session-close をして」を選ぶとそれ自体が 管理者 への手渡し＝2件目になる。閉じ提案が不要な場面は「/session-close は不要なので、このセッションを閉じてよい」を使う。
- 価格・金額の列挙はゲートが特に拾いやすい。チャートや表は添付、チャットには出さない。
関連: [[212-catering-ordoeuvre-plans]]
