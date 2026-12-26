---
count: 2
name: feedback-admin-console-ac-paths-reject-domain-prefix
description: admin.google.com の /ac/... パスに /a/{ドメイン}/ を挟むと404。管理コンソールは例外
metadata:
  type: feedback
---

`admin.google.com` の **`/ac/...` 系パスに `/a/orgiast.jp/` を挟むと 404 になる**。ドメイン全体の委任の正しいURLは公式ドキュメント記載のこれ:

```
https://admin.google.com/ac/owl/domainwidedelegation
```

クリック順: メニュー → セキュリティ → アクセスとデータ管理 → API管理 → ドメイン全体の委任の管理

**Why:** userグローバルCLAUDE.mdの「Google Workspace URL は `/a/orgiast.jp/` を必ず挟む」を機械的に適用して `https://admin.google.com/a/orgiast.jp/ac/owl/domainwidedelegation` を渡し、管理者 に404画面を踏ませた（2026-09-15）。Drive の `drive.google.com` に `/a/{domain}/` が無いのと同じ構造の例外。

**How to apply:** `/a/{ドメイン}/` を挟むのは **docs.google.com / script.google.com** のようにその形式が実在するホストだけ。`admin.google.com` の `/ac/` パスと `drive.google.com` は例外で挟まない（Drive は代わりに `?authuser=管理者@orgiast.jp`）。**URL を初めて渡す前に公式ドキュメントで実在を確認する**こと。curl では Google のボット判定ページに飛ばされて404判別ができないので、curl の結果を「検証した」と扱わない。関連: [[feedback-api-list-is-permission-scoped-not-exhaustive]]
