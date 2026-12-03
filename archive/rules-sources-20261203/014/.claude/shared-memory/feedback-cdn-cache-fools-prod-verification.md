---
status: PROMOTE
count: 3
name: feedback-cdn-cache-fools-prod-verification
description: 本番の GET API を同じURLで叩き直すとCDNの古い応答が返り「直っていない」と誤診する。検証はクエリを変える
metadata:
  type: feedback
---

デプロイ直後に**同じ URL・同じクエリ**で GET を叩き直すと、エッジキャッシュが**変更前の応答**を返すことがある。env を入れ直してデプロイしたのに「まだ未設定と返る」と見えるのはこれ。

**How to apply**: 本番の GET エンドポイントを検証するときは必ず ①クエリに使い捨てパラメータを足す（`&cb=$RANDOM`）②`curl -D -` で `X-Vercel-Cache` / `Age` を見る（`HIT` や `Age > 0` なら見ているのは古い応答）③alias ではなくデプロイ固有URLでも確認する（ただしチーム保護で 302 になることがある）。POST は同じ問題が起きないので、判定は POST 側の検証スクリプトを正とする。

**Why / 実害 (2026-09-16)**: 日報アプリの Square 連携で env 投入 → デプロイ READY → alias 反映済みなのに `/api/journal/square` が `{"ok":false,"reason":"未設定"}` を返し続けた。env の一覧・alias の指すデプロイID・作成時刻をすべて照合して「設定は正しいのに動かない」と詰まったが、**クエリを1つ足しただけで `{"ok":true,...}` が返った**（`X-Vercel-Cache: MISS` / `Age: 0`）。原因調査ではなくキャッシュを見ていただけで、この確認に数分を無駄にした。

関連: [[project-cafe-checklist-app]] [[feedback-verify-claimed-completion]] [[project-vercel-deployment-creation-blocked]]

## 索引の要約
- 同じURLで叩き直すと古い応答。クエリを変えて X-Vercel-Cache を見る
