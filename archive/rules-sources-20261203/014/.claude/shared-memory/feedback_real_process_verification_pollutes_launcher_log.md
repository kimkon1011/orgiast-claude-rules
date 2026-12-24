---
name: feedback-real-process-verification-pollutes-launcher-log
description: auto-session-launcher.mjs を「実プロセスspawn」で検証すると、io.bootLogのモックが効かず本番launcher.logに書き込まれる。fixtureパス(/private/auto-session/repo)混入で判別できる
metadata:
  type: feedback
  originSessionId: 2026-09-02-session14
  modified: 2026-09-01T16:59:47.720Z
---

**`auto-session-launcher.mjs` の「実プロセスを spawn して実 git で検証する」手法（session4/11/12/13 が使った）は、
`node:test` の `io.bootLog` モックが効かないため、既定の `~/.claude/auto-session/launcher.log`（本番ファイル）に
そのまま書き込む。** PR #206（launcher-test-log-leak, `node:test` 側の `io.bootLog` 未指定漏れ）とは**別系統の汚染源**。

## 何で気づいたか

2026-09-02 01:56 頃、`launcher.log` の tail に PR #206 マージ（`63574e0`, 00:39以降）後の時刻で
`pinnedTree=/private/auto-session/repo` の `start` / `abort` 行が複数（00:39:33 / 00:43:47 / 00:51:22 /
00:54:10 / 00:59:52 / 01:07:27）残っていた。`/private/auto-session/repo` は
`tools/auto-session-launcher.test.mjs` 内の fixture 定数（実在しないパス）そのもの。
その test ファイル自体は2箇所とも `io.bootLog` を正しくモックしているので、**node:test 経由の漏れではない**
（＝PR #206 が塞いだ穴とは別）。残る説明は、過去セッションが `main()` を素の unit test ではなく
**実バイナリとして spawn**（`node tools/auto-session-launcher.mjs` を子プロセス起動）し、
`ORGIAST_AUTO_SESSION_TREE=/private/auto-session/repo` 等の env だけ差し替えて `io.bootLog` を渡していなかった
（渡せない — 実プロセスの `io` はデフォルトのまま）ケース。

## How to apply

- `auto-session-launcher.mjs` を**実プロセスとして spawn する検証**をする時は、
  本番 `launcher.log` を汚さないよう `HOME` / `USERPROFILE` を一時ディレクトリに向けるか、
  検証専用の別ログパスを指定する仕組みを先に作ってから実行する（現状 `bootLog` の宛先は
  `os.homedir()` 固定で env override が無い＝実プロセス検証では原理的に本番ログを避けられない）。
- 実プロセス検証をした後は、**検証後に `launcher.log` を tail して自分の fixture パス
  （`/private/...` 等いかにも実在しない文字列）が残っていないか確認する**。残っていたら
  「テストの後片付け漏れ」として次のセッションへ引き継ぐか、その場で該当行だけ除去する。
- 実害は低い（Windows タスクスケジューラの `LastTaskResult` は launcher.log と無関係に決まるので
  exit code 契約そのものは汚染されない）。ただし**人間/次セッションが launcher.log を読んで
  「今夜の実バッチで何が起きたか」を追う邪魔になる**ノイズなので、放置しない。

[[feedback_test_state_leaks_into_real_environment]] [[feedback_concurrent_sessions_share_worktree]]
