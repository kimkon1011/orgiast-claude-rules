---
name: feedback-codex-report-green-but-windows-fails
description: Codex は WSL で走るので Windows 固有の失敗を検出できない。「全緑」報告のあと監督が Windows ネイティブで必ず再実行する
metadata:
  node_type: memory
  type: feedback
  count: 2
---

`codex-do` は WSL 上で動く。そこで走らせたテストは **Windows 固有の失敗を一切踏まない**ので、
Codex の「全緑」は Windows/CI(windows-latest) が緑であることを何も保証しない。

**実測 2026-09-13**: Codex は 61 テスト全緑と報告したが、Windows で走らせると enroll 系 **12本が全滅**。
真因は `spawnSync(process.execPath, ['--import', <Windows絶対パス>, ...])` で、
Node の `--import` は URL を要求するため `C:\...` を渡すと
`ERR_UNSUPPORTED_ESM_URL_SCHEME (Received protocol 'c:')` になる。POSIX パスの WSL では起きない。
修正は `pathToFileURL(p).href`。CI の windows-latest でも同じく落ちていた。

**How to apply:**
- Codex の完了報告を受けたら、**pass/fail の数字を鵜呑みにせず監督が Windows で同じコマンドを実行する**。
  数字が合わなければ Codex の環境差。
- 子プロセスに ESM を読ませる箇所（`--import` / `--require` / 動的 `import()`）は
  **必ず `pathToFileURL(...).href`** にする。Windows 絶対パスを直接渡さない。
- PowerShell・ACL・ファイルロック・パス長・CRLF に関わるテストは、Codex に書かせても
  **検証は Windows 側で行う**前提で仕様に書く（Codex 自身には検証不能だと明示する）。

**Why:** 委譲は速いが、実行環境が違うと「テストを書かせた」だけで「テストが通ることを確かめた」に
ならない。監督の verify はこの差分を埋めるためにある。[[feedback-codex-stale-base-reverts-merged-work]]
