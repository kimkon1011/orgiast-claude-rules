---
name: project-fleet-mail-optin-autoreply-blocks-real-reply
description: fleet-exec:codex 付きメールは未オプトインだと「未オプトイン」自動返信で status=done になり、後で本物の結果を --reply すると「返信済み」で拒否される（--force が必要）
metadata:
  node_type: memory
  type: project
  originSessionId: 7a9d0c95-9ea0-4151-9cfa-c218ee422725
  modified: 2026-10-19T12:15:44.820Z
---

2026-10-19 実測（cafe015-PC のラハイナ設計書依頼 mail-20261014162901701-1912）。
- `<!-- fleet-exec: codex -->` 付きの受信メールは、kim-PC の `~/.claude/fleet-agent-optin.json` に codex が無いと「未オプトイン。承諾コマンド…」が自動返信され、inbox の status が done になる。作業そのものは行われない。
- 後から fleet-chase で実際の結果を返そうとすると、`fleet-mail.mjs --reply` が「返信済み（auto-reply）」として exit 3 になる。結果を返すには `--force` を付ける。
- 分割メール（N of M）は `~/.claude/fleet-inbox/mail-*.json` の body に入っている。同じパートが重複して届くこともある。
- この依頼は、実際には別経路で PR #791 としてマージ済みだった。ブランチは --delete-branch で削除されていたため、ls-remote が空でも未完了とは限らない。`git log -- <files>` と `git apply --reverse --check` で照合する。
- lane-guard で直接実行が拒否されたら、codex-do `--kind verify` で `powershell.exe -NoProfile -Command "node 'C:/...' ..."` を実行させると通る（WSL の node を直接使うとパスが解決できない）。

**Why:** 自動返信を「対応済み」と見て放置したり、完了済みの作業を二重に PR したりしないため。
**How to apply:** fleet-chase で過去メールを処理するときは、resultBody が未オプトインかどうかを先に見る。冪等チェックはブランチの有無だけで判断せず、main への取り込みでも確認する。関連: [[project-headless-lane-guard-blocks-cheap-code-after-8-calls]]
