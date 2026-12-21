---
name: reference-prtimes-press-kit-api
description: PR TIMES のプレスキット（ロゴ・代表写真・公式プロフィール文）は非公開JSON APIで丸ごと取れる。画面レンダリングだけでは代表写真が取れない
metadata: 
  node_type: memory
  type: reference
  originSessionId: 70f21469-faee-48d0-84ee-8557eff6db18
  modified: 2026-08-25T11:40:22.579Z
---

PR TIMES のプレスキットタブ（`https://prtimes.jp/main/html/searchrlp/company_id/{ID}?tab=press_kit`）は Radix タブの CSR で、**headless Chrome の `--dump-dom` でもロゴ2件しか出てこない**（代表写真など他カテゴリは DOM に現れず、タブをクリックしても変わらない）。裏で叩いている JSON API を直接取るのが正解:

```
https://prtimes.jp/api/press_kit.php/press_kit/companies/{COMPANY_ID}/logos
https://prtimes.jp/api/press_kit.php/press_kit/companies/{COMPANY_ID}/images
https://prtimes.jp/api/press_kit.php/press_kit/companies/{COMPANY_ID}/profiles   ← 代表者の顔写真＋公式プロフィール文
https://prtimes.jp/api/press_kit.php/press_kit/companies/{COMPANY_ID}/documents
```

認証不要・`User-Agent` を付ければ 200。各 result に `download_url`（原寸）、`thumbnail_urls`（w480/w720/w960/w1480）、`width`/`height`、`description`（プロフィール本文）が入る。

- **株式会社オージャストの company_id = 55979**（プレスリリース16本／プレスキット19点／代表写真 2832×3776）
- リリース一覧の API: `https://prtimes.jp/api/company_content.php/companies/{ID}/press_releases?limit=40`

**How to apply:** 会社の公式写真・ロゴ・受賞歴の一次ソースが要るとき（プロフィール作成・登壇資料・広報物）は、まずこの API を叩く。API の在り処を探す必要がある同種の CSR サイトでは、Chrome を `--remote-debugging-port` で起動して Node のグローバル `WebSocket` から CDP に繋ぎ `Network.requestWillBeSent` を録るのが速い（Playwright の追加インストール不要）。会社情報の正誤は [[user-orgiast-group-profile]] より **PR TIMES 公式リリースを優先**すること（実際に受賞名と認定名がメモリ側で誤っていた）。

## 索引の要約
- 代表写真/公式プロフ文は /api/press_kit.php 経由（画面からは取れない）
