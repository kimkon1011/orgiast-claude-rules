---
name: feedback-open-the-screen-for-kim-not-launcher
description: 人の操作が残る作業（CAPTCHA のチェック等）でも、デスクトップのランチャーを渡さず Claude が kim-PC 上で画面を開いて入力済みにし、kim には最後のチェック・送信だけを頼む
metadata:
  node_type: memory
  type: feedback
  originSessionId: acf493cf-44f8-4fcf-9257-2c5d8787c09d
  modified: 2026-10-28T11:33:31.275Z
---

kim の PC で人の操作が1つだけ残る作業（画像認証のチェック、送信確認ダイアログなど）では、「デスクトップの .cmd をダブルクリックして」と頼まない。Claude が Start-Process などで kim-PC 上にその画面を開き、入力を済ませた状態にしてから、「開いている◯◯の画面でチェックして送信」だけを頼む。

**Why:** 2026-10-28、フォーム4件（reCAPTCHA 2件・自動操作が迷惑判定2件）で、入力済みフォームを開くランチャーをデスクトップに置いて kim に起動させた。kim「わざわざデスクトップのクリックをしないとできないの？そちらでできないのかな？」「今後もそうしてくれるかな？できるだけユーザーの手間をかけさせないことを優先して」。Claude が同じ PC で実行できる操作（ランチャーの起動）まで手渡していた。

**How to apply:** 手渡しを書く前に、「その手順のうち Claude が kim-PC で代わりに実行できる部分（起動・画面を開く・入力・移動）」を全部先に実行し、残りが規約上・仕組み上 人にしかできない1手（CAPTCHA・本人確認・支払い確定など）だけになってから頼む。デスクトップのランチャーは、Claude が実行できない別 PC・スマホ向けにだけ使う。[[feedback-minimize-user-work-absolute]] の具体化。
