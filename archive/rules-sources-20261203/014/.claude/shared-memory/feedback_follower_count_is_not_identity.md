---
name: feedback-follower-count-is-not-identity
description: 「友だち/購読者が N 人」は誰なのかの証拠にならない。宛先の身元を ID で確認できない一斉送信（LINE broadcast 等）は使わない
metadata:
  node_type: memory
  type: feedback
  originSessionId: ece0546c-fb16-4541-be23-7be10ec51cdc
  modified: 2026-10-23T12:06:06.929Z
  count: 2
  critical: true
  status: PROMOTE
---

宛先を名前で指定された送信では、送る前にその人の ID（LINE userId・メールアドレス・Discord ID）を照会して一致を確認する。人数・件数・「1人しかいない」から身元を推定して一斉送信しない。

**Why:** 2026-10-23、kim の「すでに友達」（和気さんが kim 個人の LINE の友だちだという意味）を「連携bot の友だち」と読み違えた。さらに insight/followers=1 を見て「その1人＝和気さん」と思い込み、LINE broadcast で和気さん宛ての相殺依頼を送った。実際の1人は kim 本人（きむこん）で、和気さんには届かず、「送りました」と誤った完了報告をした。followers/ids は 403 で身元を確認できない状態だったのに、確認できないまま送った。

**How to apply:**
- 送信先の身元を API で確認できないなら送らない。kim に「この人は bot の友だちではない／ID 未取得」と報告し、友だち追加リンクなどの代わりの経路を出す。
- user の短い返答（「すでに友達」「もうある」）が2通りに読めるときは、どの対象の話かを照会で確定してから動く。一番都合のいい解釈で進めない。
- 完了報告の「届いた相手」は、API の 200 ではなく宛先 ID で検証してから書く。
- 機械化: nightly-repo `tools/pretooluse-line-broadcast-guard.mjs` が broadcast/narrowcast を deny する（PR #1043、2026-10-23 マージ、rollout は immediate deny。kim-PC で登録済みの実コマンドが broadcast→deny、push→素通りを実測）。他 PC は converge で入る。
関連 [[reference-line-oa-renkei-bot]] [[project-toho-card-4810-cafe-misuse]]
