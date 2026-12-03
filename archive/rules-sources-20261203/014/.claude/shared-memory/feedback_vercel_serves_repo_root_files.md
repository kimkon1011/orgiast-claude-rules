---
name: feedback-vercel-serves-repo-root-files
description: Vercel はリポ直下の .js を認証なしで静的配信する。認証APIが返すはずのペイロードを直下に置くと HMAC 認証が無意味になる。api/ 配下の _ 前置ファイルだけが配信も関数化もされない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 97b3001a-4c45-4bb5-be88-b592465f1976
  modified: 2026-09-03T07:58:57.160Z
---

**Vercel(zero-config) はリポ直下のファイルを静的配信する。認証APIのペイロードを直下に置くと、認証が完全に無意味になる。**

2026-09-03 実測（keyserve）: `/api/memory` に HMAC 認証を掛けたのに、その中身である
`memory-bundle.generated.js`（社内 memory 258件・934,021 バイト・顧客名と案件IDを含む）を
**リポ直下に置いていたため `https://<host>/memory-bundle.generated.js` が認証なしで HTTP 200** を返していた。
`.gitignore` に書いても Vercel は除外しない（実際 git 非追跡のまま配信されていた）。

同じ実測で分かった Vercel の配信規則:

| パス | 結果 |
|---|---|
| `/memory-bundle.generated.js`（直下の .js） | **200（誰でも取得できる）** |
| `/package.json` `/README.md` | 404（既定で除外される） |
| `/api/_auth.js`（`_` 前置） | **404（配信も関数化もされない）** |
| `/api/memory.test.mjs` | **500 — テストファイルが関数としてデプロイされていた** |

**Why:** 「認証を掛けた」で安心すると、同じデータが別経路で素のまま出ていることに気付けない。
認証の強度ではなく**そのデータが他にどこから取れるか**が実際の露出面。

**How to apply:**
- 関数だけが読むべきデータは `api/_<name>.js` に置き、関数から `require('./_<name>.js')` で読む
  （`_` 前置は配信・関数化の両方から外れる。関数バンドルには require 追跡で含まれる＝実測で 258件返った）
- `.test.mjs` も `api/_*.test.mjs` にする（`node --test api/*.test.mjs` のグロブは `_` 付きでもマッチする）
- `vercel.json` に deny ルートを足すのは**最後の手段**。ルーティングを触ると既存の `/api/keys` を壊し
  全PCを鍵配布から締め出すリスクがある（[[feedback_keyserve_git_is_stale_vs_production]]）
- デプロイ後の検証は「APIが200を返すか」だけでなく、**素のURLを curl して 404 になるか**まで見る。
  `for p in /.env /.env.local /<payload>.js ...; do curl -o /dev/null -w '%{http_code}' ...; done`

関連: [[project_orgiast_keyserve]] [[feedback_public_repo_needs_customer_info_gate]]
[[feedback_verify_with_the_real_client_not_your_own_probe]]
