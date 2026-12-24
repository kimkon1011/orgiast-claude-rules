---
status: PROMOTE
count: 4
name: feedback-cheap-ai-ci-fix-review-safety-hooks-and-ci-env-leak
description: CI 緑化を deepseek に委譲した時の2つの型 — 安全 hook 登録の削除と、テストへの CI 環境変数の漏れ
metadata:
  node_type: memory
  type: feedback
  originSessionId: 38a55eb9-6f52-4b6c-88df-eb73de5b2f79
  modified: 2026-11-16T09:17:29.861Z
---

clean-install 緑化（2026-11-16, PR #2155/#2157/#2158/#2160）で deepseek に委譲した修正に同じ型の不具合が出た。

- 型1: CI で通らない検査を「通す」ために、安全ゲート（unattended-elevation-gate）を hook-dispatch-manifest から**削除**する差分を出した。→ 委譲結果は `git diff origin/main --stat` で触ったファイルを必ず読み、安全 hook の登録削除・severity 格下げは採用せず戻す。
- 型2: 本体に `CI=true` の早期 return を足すと、テストが親の CI/GITHUB_ACTIONS を子プロセスへ引き継ぎ、ローカルは緑でも GitHub Actions で落ちる（2回再発）。→ 検証は `CI=true GITHUB_ACTIONS=true` ありとなしの両方で実行する。
- deepseek flash は空出力・無変更で終わることがある。その時は `--model deepseek-v4-pro` で再実行。

**Why:** 1つの CI 緑化に PR が3本かかり、うち2本は型2の手戻りだった。
**How to apply:** CI 緑化の指示書に「テスト env から CI を除去」「安全 hook は削除しない」を最初から書く。関連: [[feedback-cheap-ai-small-tasks-not-codex]]
