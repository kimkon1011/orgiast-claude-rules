---
name: feedback_hooks_no_process_exit_use_stdin_timeout
description: orgiast-claude-rules の hook は process.exit 禁止（selftest-guards が静的検査、CI 必須）。stdin 待ち対策は setTimeout→process.exit ではなく tools/lib/hook-stdin.mjs の readStdinWithTimeout（stdin.destroy で自然終了）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1cb0ce91-a933-4115-ae0a-526f530b0ba3
  modified: 2026-09-11T01:30:51.257Z
---

2026-09-11、hook 24 本に `setTimeout(() => process.exit(0), 4000).unref()` の自己終了ガードを入れて PR #359 を出したところ、CI の `node tools/selftest-guards.mjs` が 2 FAIL（fable-session-guard / makimono-gate の「process.exit を使わない」不変条件）。

**Why:** Windows で top-level await と process.exit を併用すると hook が落ちて stdout の注入（additionalContext）が捨てられる実害が過去にあり、リポジトリは「hook は `isEntry` で起動し自然終了で exitCode を返す」を規則化している。ガード目的でも process.exit を書けば静的検査に落ちる。

**How to apply:**
- stdin 未クローズで残留する対策は `tools/lib/hook-stdin.mjs` の `readStdinWithTimeout(ms)`（timeout で `process.stdin.destroy()`。Node の async iterator は ERR_STREAM_PREMATURE_CLOSE を握りつぶすので `for await` が正常終了する）を使う。`fs.readFileSync(0)` の同期読みは timer が効かないので禁止。
- hook を触る PR は push 前にローカルで `node tools/selftest-guards.mjs` を通す（CI と同じコマンド）。
- 関連: [[project_hook_process_pileup_2026_09_11]]
