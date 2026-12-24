---
name: clasp-create-overwrites-manifest-and-misplaces-claspjson
description: clasp create --rootDir は appsscript.json を既定値で上書きし、.clasp.json を rootDir ではなく cwd に置く。create 後に両方を直してから push する
metadata:
  node_type: memory
  type: feedback
  originSessionId: dcc694dd-80a6-4cee-8c8c-247fe07a4676
  modified: 2026-10-03T02:11:22.037Z
---

`clasp create --type standalone --rootDir <dir>` を実行すると、(1) `<dir>/appsscript.json` が timeZone=America/New_York の既定 manifest で**上書き**される（Drive 高度サービス・oauthScopes が消える）、(2) `.clasp.json` は `<dir>` ではなく**カレントディレクトリ**に生成される（rootDir は相対パス `..\\<dir>` で書かれる）。

**Why:** 2026-09-28 トライアル雇用契約書 GAS で実測。manifest が消えたまま push すると Drive.Files が未定義で setupOnce が落ち、`.clasp.json` が別リポジトリ（CLAUDE.md配布）に混入した。

**How to apply:** create は空ディレクトリで実行するか、create 後に ① appsscript.json を Write で正本に戻す ② `.clasp.json` を `<dir>` に `{"scriptId":..., "rootDir":"."}` で作り直し、cwd 側の誤生成ファイルを削除 ③ `clasp -P <dir> push -f` → 別ディレクトリに `clasp clone` して read-back。関連: [[feedback_gas_clasp_unified]] [[gas-cmd-folder-gets-domain-reader-by-default]]
