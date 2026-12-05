---
name: project-rebooth-google-ads-domain
description: rebooth.co.jp の Google 広告出稿判断（ドメイン名義変更は不要、照合対象は広告主確認の法人名、Claude に Google 広告管理画面の経路なし）
metadata:
  node_type: memory
  type: project
  originSessionId: 72686a0c-ff7a-4f2f-803f-46c049b28948
  modified: 2026-10-23T07:28:17.766Z
---

2026-10-23 判断: rebooth.co.jp（登録者=株式会社Reブース、DNS=ムームードメイン、A 157.7.44.179、CNAME なし）はドメイン名義を変えずにオージャストの Google 広告アカウント 918-553-2459 から出稿する案Bを推奨。

- Google 広告ポリシー（adspolicy/answer/12499303）の照合対象は「広告主確認の正式名 or 確認済みドメイン名」とビジネス名の一致。サイトのフッターは「© Orgiast Co.,Ltd.」なのでビジネス名は「株式会社オージャスト」で揃う
- 前回の不承認（2025-12〜）は orgiast-product.jp 向け広告の「不正使用されているサイト」判定。原因候補は www の残った CNAME。アカウント停止ではない（Wedia 今井さんとのスレッド 2026-02）
- .co.jp は1組織1ドメインで、名義移転は指定事業者経由。広告審査への効果は見つからず

**Why:** 「ハッキングされたから名義を変える」発想で、不要な移転申請をしないため。
**How to apply:** Reブース関連の広告相談ではまずこの前提を使う。Google 広告の管理画面に Claude の経路（MCP/API）はないので、入稿は人の操作が1回要る。Google Ads API 接続ができれば、この手作業は消せる。[[reference-google-ads-accounts]]
