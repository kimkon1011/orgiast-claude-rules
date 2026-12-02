---
name: feedback-redirect-truncates-before-command-fails
description: "`cmd > file` はコマンドが失敗しても先にファイルを 0 バイトにする。git show / curl で既存ファイルを同期する時は一時ファイルへ書いてから mv する"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 5eddcf5c-8bf6-4501-bc71-bd44ea664ba9
  modified: 2026-08-30T10:56:20.098Z
---

## 索引の要約
`git show A:path > file` は **git が失敗してもファイルを先に空にする**。同期は tmp へ書いて mv。

**シェルのリダイレクトはコマンドを起動する前にファイルを開いて切り詰める**。
だから `git show origin/main:tools/x.mjs > tools/x.mjs` が
`fatal: path ... exists on disk, but not in ...` で落ちても、**tools/x.mjs は 0 バイトになっている**。

2026-08-30 実害: マージ直後に `origin/main` をまだ fetch していない状態でこの形を3ファイル分ループで回し、
**3ファイルとも 0 バイトにした**。`echo "synced $f"` が `git show` の失敗と無関係に走っていたので
ログ上は "synced" が3行並び、**成功したように見えた**。

**How to apply:**
- 既存ファイルを外部から取り直す時は必ず **一時ファイル経由**:
  `git show <ref>:<path> > /tmp/x.$$ && mv /tmp/x.$$ <path>`
  （`&&` なので失敗時は元ファイルが無傷で残る）
- `git show <ref>:<path>` を使う前に **`git fetch` を済ませる**。マージ直後のローカル `origin/main` は古い。
- ループ内の `echo "OK $f"` は**直前のコマンドの成否と連動させる**（`&& echo`）。
  無条件の echo は [[feedback_exit_zero_hides_nightly_batch_failure]] と同じ「成功に見える失敗」を作る。
- 同期後は**バイト数を出す**（`wc -c`）。0 バイトは即座に目に入る。

**Why:** リダイレクトの切り詰めはコマンドの終了コードより前に起きるので、
「失敗したから元のまま」という直感が成立しない。
[[feedback_distributed_tooling_silent_noop]] [[feedback_inline_shell_edits_mangle_regex_escapes]]
