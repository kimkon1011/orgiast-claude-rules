---
name: entrypoint_guard_breaks_under_symlink
description: import.meta.url === pathToFileURL(process.argv[1]) は symlink 経由の呼び出しで偽になり、main() が走らず無音で終わる
metadata:
  type: reference
---

`C:/Users/uers/orgiast-claude-rules` は `C:/Users/uers/Downloads/orgiast-claude-rules` への **symlink**。
hook は前者のパスで呼ぶため、スクリプト末尾の

```js
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) { await main(); }
```

が **偽**になる（import.meta.url は実体パス、argv[1] は symlink パス）。main() が走らず、
エラーも出ないので「テストは全緑なのに本番で何もしない」状態になる。

**How to apply:** エントリポイント判定は両辺を `fs.realpathSync` で実体化してから比較する。
`--debug` フラグ（stderr に走査件数と捕まえた例外を出す）を最初から付けておくと、この型を1コマンドで切り分けられる。
fail-open（常に exit 0）の設計は、この無音故障とセットで来る。 [[session_claims_ledger_filters_candidates]]
