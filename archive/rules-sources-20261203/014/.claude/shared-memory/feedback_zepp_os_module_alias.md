---
name: feedback-zepp-os-module-alias
description: Zepp OS の Zeus CLI をローカル install するときは _moduleAliases を project package.json に書く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 853094d4-3ffc-4a66-b1f2-90bb9c1f190f
---

Zepp OS の `@zeppos/zeus-cli` をプロジェクトローカル install (`npm i -D @zeppos/zeus-cli`) すると、`zeus` 実行時に `Cannot find module 'zeppos-app-utils'` か `TypeError: devicesData is not a function` で落ちる。

**Why:** zeus-cli は `private-modules/zeppos-app-utils` を bundle してあり、`@zeppos/zeus-cli/package.json` の `_moduleAliases` で path を切っている。だが `module-alias/register` は **プロジェクトルートの package.json の `_moduleAliases`** を読みに行く挙動なので、`zeus-cli/package.json` の alias は無視される。さらに npm の `zeppos-app-utils@1.0.0` という別パッケージを入れると、こちらが require され `fetchDevices` モジュールが無くて落ちる。

**How to apply:** Zepp OS プロジェクトの `package.json` に以下を必ず追加する:

```json
"_moduleAliases": {
  "zeppos-app-utils": "node_modules/@zeppos/zeus-cli/private-modules/zeppos-app-utils"
}
```

そして npm の public `zeppos-app-utils` は **install しない**。

グローバル install (`npm i -g @zeppos/zeus-cli`) なら module-alias がうまく解決するのでこの問題は起きない。プロジェクトローカルでやる時のみ罠。

由来: 2026-05-23 に[[project-orgiast-watch]] セットアップ時に踏んだ。
