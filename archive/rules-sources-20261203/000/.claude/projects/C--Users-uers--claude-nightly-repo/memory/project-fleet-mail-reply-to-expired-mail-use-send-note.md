---
name: project-fleet-mail-reply-to-expired-mail-use-send-note
description: fleet-mail --reply は元メールが expired だと「返信なし（expired）」で届かない。送信元ラベルへ --send --kind note で新規送信する
metadata:
  node_type: memory
  type: project
  originSessionId: 431371c1-877b-45c3-9423-1b72aade471e
  modified: 2026-10-20T20:08:09.421Z
---

fleet-chase が再ディスパッチした依頼メールは元メールがサーバ側で `expired` になっていることが多く、`fleet-mail.mjs --reply <id>` は `--force` を付けても「返信なし（expired）」で終わる（--force はローカルの返信済みチェックしか外さない。2026-10-21 実測、mail-1792314496207-b125667c）。

**Why:** `--reply` は `status === 'failed'` のときだけ手動 note に切り替える実装で、`expired` はそのまま exit 1 になる。

**How to apply:** `~/.claude/fleet-inbox/<id>.json` の `from` ラベルを確認し、`--send --to <from> --kind note --body-file <file> --why "[回答・返信不要] <元id> への返信"` で送る。本文冒頭に「元メール expired のため note で再送」と書く。同件の判断は pending-decisions に既登録のことが多いので、`--add` の前に `--list` の出力を元メール id で検索して既存 ID を使う（[[project-fleet-chase-redispatches-decided-expired-mail]]）。
