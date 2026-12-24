---
status: PROMOTE
count: 4
name: feedback-codex-do-irreversible-word-in-prohibitions
description: codex-do の指示書に「git push」「pr-land」等を禁止事項として書くだけで irreversible 判定になり、安いレーンへ回らず exit 75（2026-11-17）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 753f7841-4f68-41b5-8a7f-d8dc6092d03d
  modified: 2026-11-17T13:06:49.471Z
---

codex-do.mjs の detectIrreversibleSideEffect は指示書の全文を正規表現で見る。禁止事項に「`git push --force` は使わない」と書くだけで irreversible=true になり、fallback が無効化される。Codex の cooldown 中は安いレーンへ回らず、`deferred codex_cooldown`（exit 75）で終わる。2026-11-17 に011NEXTで2回空振りした。

- 対象語: `git push`、`gh pr merge`、`notify-管理者`、`send_message`、`fleet-mail --send`、`gmail-draft --send`、`vercel deploy --prod` など
- 起動前に `--dry-run` で `irreversible:` の警告行が出ないことを確かめる
- push・PR は指示書から外し、監督が自分で `pr-land.mjs` を実行する。禁止事項は「リモートへの送信（プッシュ）はしない」のようにコマンド名を使わずに書く
- cheap-first は複数レーンを順に走らせる。1本目が作業を終えていても2本目が同じ作業をやり直すため、「元ファイルのバックアップ」が書き直し後の内容で上書きされることがある。消したくない元データは、委譲する前に監督が自分で控える

**Why:** 無人の毎時起動で、Codex の待機中に安いレーンへ流せず時間を失うため。
**How to apply:** codex-do に渡す指示書の禁止事項・手順を書いたら、送信系のコマンド名が入っていないかを見る。

関連: [[project-cheap-code-deepseek-unrecognized-model]] [[project-codex-do-fallback-unrelated-output-and-pr-merge-worktree-error]]
