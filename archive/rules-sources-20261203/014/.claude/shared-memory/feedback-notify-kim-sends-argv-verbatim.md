---
count: 2
name: feedback-notify-管理者-sends-argv-verbatim
description: "tools/notify-管理者.mjs は process.argv.slice(2).join(' ') をそのままDM本文として送る。--help 等のフラグを渡すと「--help」という空DMが 管理者 に飛ぶ"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 516c55ad-71a7-41e7-8cd3-a03b26ce05cb
  modified: 2026-10-08T17:56:28.422Z
---

# notify-管理者.mjs にフラグを渡すと、その文字列がそのまま DM になる

`[path]` の `main()` は
`await notify管理者(process.argv.slice(2).join(' '))` で、**引数の解釈を一切しない**。
usage を知ろうとして `node notify-管理者.mjs --help` を実行すると、成功時は stdout/stderr に何も出ないため
「無出力＝失敗」と誤認しやすいが、実際は 管理者 へ本文 `--help` の DM が送信されている（2026-10-09 実測・1通送信→削除）。

**Why:** 他の社内ツール（gas-overlay-push.mjs 等）は `--help` で usage を出さないだけで無害だが、
notify-管理者 だけは**引数＝送信内容**なので、確認のつもりの1コマンドがそのまま人に届く。

**How to apply:**
- インターフェースを知るにはファイルを Read する。`--help`/`--dry-run` 等を**絶対に渡さない**。
- 誤送信したら `POST /users/@me/channels` → `GET /channels/{id}/messages?limit=10` で
  自分(bot)の該当メッセージIDを引き、`DELETE /channels/{id}/messages/{id}` で消せる（bot 自身のメッセージのみ）。
  トークンは `~/.claude/orgiast-discord-bot-token.txt`、宛先は `~/.claude/orgiast-discord-user-id.txt`。**値は出力しない**。
- 送信後は stdout が空でも成功のことがある。配信確認は上記 GET で直近メッセージを見る。
- 関連: [[project-autopilot-headless-cost-enforce-blocks-verify]]
