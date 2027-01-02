---
name: feedback-fleet-lock-reclaim-deadlock
description: fleet 系の acquireLock は残留した *.lock.reclaim フォルダで永久に locked になる。「PC が受信しない」はまずこれを疑う
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8db64035-7df9-4491-96a8-8222b1a387a0
  modified: 2026-11-04T00:52:14.454Z
---

fleet-mail.mjs の acquireLock は回収中の印として `<lock>.reclaim` フォルダを mkdir する。プロセスがその間に死ぬと印が残り、以後は mkdir EEXIST → null で毎回 `locked` のまま終わる。終了コードは0なので、タスクスケジューラ上は成功に見える（沈黙 failure）。2026-11-01 の kim-PC で実測: fleet-mail が 10/30〜2日、SessionStart 受信が 10/20〜、収束同期が 10/22〜止まっていた。

**再発 2026-11-02 21:53〜11-04 09:08**（pid 72520 が死亡、reclaim は 22:02 作成）。恒久修正を「共通リポで実装する」と書いたまま放置したのが原因 → 11/04 に Codex で `fix/fleet-lock-reclaim-stale`（古い reclaim の自動削除＋回収不能時は非0終了）を実装。
- 復旧後も「未取得の古いメールが20件ずつ」しか来ないので、特定のメールを急ぐときはサーバーに `mail-trace`（why 部分一致＋since）で ID を探し、`mail-get` で直接本文を取る（どちらも読み取りのみ。混雑 `busy` は数秒おきに再試行）。

**Why:** 「相手 PC が受信しない」「poll が 2d 前」を、セッションを開いていないせいだと誤認しやすい。受信は定期タスクの担当で、セッション数とは関係ない。

**How to apply:** `fleet-status.mjs` で poll が古ければ、`~/.claude/fleet-mail-poll-timing.jsonl` の outcome を見る。`locked` が続いていれば `~/.claude/*.reclaim` を一覧し、ロックの pid が死んでいることを確かめてから reclaim フォルダとロックを消す。恒久修正（古い reclaim の自動回収と locked 連続の通知）は共通リポで実装する。関連: [[feedback-sessionstart-hook-budget-breaks-vscode-init]]
