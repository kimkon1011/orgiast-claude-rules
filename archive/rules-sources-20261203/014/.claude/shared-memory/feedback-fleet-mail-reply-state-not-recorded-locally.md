---
status: PROMOTE
name: feedback-fleet-mail-reply-state-not-recorded-locally
description: "fleet-mail.mjs --reply は送信するだけでローカルの inbox JSON を更新しない。resultBody=\"\" は「未返信」の証拠にならない。実際に同じ mail へ8回重複返信した（2026-09-30〜10-01 実測）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: cd42bd1c-25c2-4e20-8476-2529b6737cfd
  modified: 2026-10-02T08:18:58.158Z
  count: 4
---

`tools/fleet-mail.mjs` の `--reply` は `request('mail-reply', { id, from, resultBody })` を投げて `fleet-mail-sent.jsonl` に1行追記するだけで、**`~/.claude/fleet-inbox/<id>.json` の `resultBody` / `status` を書き戻さない**。したがってローカルの inbox ファイルを見ると、返信済みでも `status:"new"`, `resultBody:""`, `readAt` だけ入った状態のまま残る。

**Why:** 2026-10-01、停滞セッション 0545eb21（目的は PR #520 = `/session-close` の偽成功報告修正・マージ済み）の自動再開で、セッションが最後に「保留中の依頼」として挙げていた PR TIMES 棚卸し（mail-20260930025443490-7265）に返信しようとした。ローカル JSON が `resultBody:""` だったため未返信と判断したが、`fleet-mail-sent.jsonl` を見ると**同 mail への reply が既に7回**（02:56 / 09:47 / 09:52 / 09:53 / 10:08 / 10:09 / 10:13 UTC）、自分で8回目を送ってしまった。セッションが再開されるたびに同じ返信が積み上がる構造。

**How to apply:**
- 「返信済みか」を判定するときは inbox JSON の `resultBody` を見ない。**正本は `~/.claude/fleet-mail-sent.jsonl`**（`action:"reply"` の行）と送信先シート。ローカル JSON は受信メタしか持たない。
- 停滞セッションの再開で「未返信の fleet-mail がある」と結論する前に、必ず `fleet-mail-sent.jsonl` を同じ id で grep する。1件でも reply があれば返信済み。
- 恒久修正は PR #611（2026-10-02 マージ・main 5601a0d）: `--reply` は送信前に sent.jsonl と inbox の status=done を見て、返信済みなら **exit 3 で送らない**（再送は `--force` のみ）。送信成功後は inbox JSON に `status:"done"`/`resultAt`/`resultBody` を書き戻す。exit 3 を見たら「もう返した」なので再送しない。GAS 側の (id, from) 重複排除は未実装のまま。PR #611 より前の実行ツリーでは旧挙動なので、sent.jsonl の grep を引き続き先に行う。
- 具体例: `mail-20260930025443490-7265`（PR TIMES リリース候補の棚卸し）は **2026-10-01 時点で返信済み。再返信しない**。

関連: [[feedback-verify-supplied-values-before-using]] / [[feedback-verify-claimed-completion]] / [[project-session-close-pipeline]]

## 索引の要約
- PR #611(2026-10-02) で返信済み id は exit 3 で止まり inbox も書き戻すようになった。それ以前の実行ツリーでは `resultBody:""` は未返信の証拠にならない。正本は fleet-mail-sent.jsonl。同 mail に8回重複返信した実害（mail-20260930025443490-7265 は返信済み・再返信禁止）
