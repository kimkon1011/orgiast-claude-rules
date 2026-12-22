---
name: discord-bot-token-file-is-wrong-bot
description: 秘書ランの Discord 収集で ~/.claude/orgiast-discord-bot-token.txt を使うと全チャンネル 403。実際に使える token は _dscan_*.mjs にハードコードされている方。
metadata: 
  node_type: memory
  type: project
  originSessionId: 40fc9964-333f-4330-98c8-decbb9d655e8
  modified: 2026-09-14T11:22:46.161Z
---

秘書ラン（Phase A/B の Discord 収集）で `C:/Users/uers/.claude/orgiast-discord-bot-token.txt`（先頭 `MTUwODQzMzkwMjUxODE0MTAw`）を使うと、orgiast guild の**全 379 チャンネルが 403** になり、mentions 0 件で「着信なし」と誤報告する。

実際に guild アクセスを持つのは `C:/Users/uers/.claude/secretary-state/_dscan_0914_1850_full.mjs` 等にハードコードされている token（先頭 `MTUxMTY4NDc2NzU0Njg3MTgxOA`）。2026-09-14 実測で前者 403 / 後者 200。

**Why:** token ファイル名が正しそうに見えるので、403 を「bot が guild に入っていない」「Discord 側の仕様」と誤診しやすい。実際は別 application の token が置かれているだけ。

**How to apply:** Discord REST を叩く前に `curl -o /dev/null -w "%{http_code}" -H "Authorization: Bot $T" .../channels/1382586377245425796/messages?limit=1` で 200 を確認してから全チャンネル走査に入る。403 なら token を `_dscan_*.mjs` の値に差し替える。スキャン結果の `channelsSkipped` が大きい時は「着信なし」と結論せず token を疑う。関連: [[secretary-run-lock-stale-pid]]
