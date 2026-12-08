---
name: platform-bash-tmp-differs-from-node-tmp
description: Git Bash の /tmp は C:\Users\<user>\AppData\Local\Temp に実在するが、ネイティブ node の /tmp は C:\tmp に解決される。bash リダイレクトで /tmp に書いたファイルは node から読めず、node 側の後片付けも届かない
metadata: 
  node_type: memory
  type: reference
  originSessionId: 9fe85169-e89f-4d75-8e3f-f8afbf21d990
  modified: 2026-09-13T17:40:59.761Z
---

Git Bash(MSYS) の `/tmp` は **実体 `C:\Users\<user>\AppData\Local\Temp`**（`cygpath -w /tmp` で確認可）。
一方、Windows ネイティブの node が `/tmp/x.json` を解決するのは **`C:\tmp\x.json`**（存在しない）。同じ文字列 `/tmp` が別の場所を指す。

**実害（2026-09-14 実測）**: `node tools/keyserve-enroll.mjs --pc X --json > /tmp/enroll_out.json` は bash 側で
**無事に書けている**（2354B・トークンを含む）。その直後の `node -e "require('/tmp/enroll_out.json')"` は
`MODULE_NOT_FOUND` で落ち、**「書き込みに失敗した」と誤読**して再実行しがち。さらに node 側の後片付け
（`fs.rmSync('/tmp/...')`）は `C:\tmp` を見るので**本物の一時ファイル＝秘密が残留する**。

**How to apply:**
- 一時ファイルのパスは最初から Windows 形式（`C:/Users/.../Temp/...` か `os.tmpdir()`）で統一し、**bash と node で同じ文字列を共有しない**。
- 失敗したリダイレクトを「書けていない」と決めつける前に `ls -la /tmp/<name>` で実在を確認する。
- **秘密を bash リダイレクトで `/tmp` に落としたら、後片付けも bash 側（`rm -f /tmp/<name>`）で行う**。node の cleanup に任せない。
- 代替: 最初から外部に触れない一発スクリプト（Write → node 実行）にし、シェルの引用符・パス変換・秘密の一時ファイルを全部消す。

関連: [[platform-pnpm-symlinks-msys-paths-break-windows-node]] [[platform-wsl-cd-msys-path-conversion]] [[feedback-delegation-paths-fail-silently]]
