---
status: PROMOTE
count: 14
name: feedback-auto-progress-check-runs-in-cmd-not-grep
description: "auto-progress の --check は Windows では cmd.exe で走るため grep/sed を含むと check_error（'grep' は内部コマンド…）になる。判定は gh の出力を node で見る形にする"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 37157693-5b74-48ba-90e6-f63c636de57a
  modified: 2026-10-23T08:11:01.577Z
---

`tools/auto-progress.mjs --add-check --check "<cmd>"` で入れた check は `auto-progress-check.mjs` の `spawnSync(..., {shell:true})` で実行される。Windows では **cmd.exe** なので POSIX の `grep` / `sed` / `awk` / `test -q` は無く、必ず `check エラー: 'grep' は、内部コマンドまたは外部コマンド…` になる（2026-10-23 実測: PR #1028 の行 `gh pr view … --jq .state | grep -q MERGED` が check_error のまま放置され、next-session に「check エラー」TODO が残った。実際には 07:34:08Z に MERGED 済みだった）。

**Why:** check_error は「未達」と区別されて next-session に TODO として起票されるが、原因は対象の状態ではなくコマンドの移植性。放置すると期限まで毎回同じ誤検知が積まれ、完了済みの作業が未完了扱いで残る。
**How to apply:** Windows で check を書くときは `grep -q` を使わない。`gh pr view … --json state` の結果を node で判定する（例: `node -e "const{execSync}=require('child_process');process.exit(JSON.parse(execSync('gh pr view 1028 --repo kimkon1011/orgiast-claude-rules --json state',{encoding:'utf8'})).state==='MERGED'?0:1)"` の引用符が通らない場合は `findstr /C:MERGED >NUL`）。既に check_error で残っている行は、`~/.claude/auto-progress-ledger.jsonl` の該当行を `status:"done", checkResult:"done"` に直し（checkPromise は done/done を短絡する）、next-session の `<!-- auto-progress-check:… -->` 行を消す。恒久策（addCheck 側で win32 の grep を findstr へ変換する）は未実装。関連 [[project-executor-usage-timeout-predicate]] [[feedback-handoff-plain-language-no-claude-chores]]
