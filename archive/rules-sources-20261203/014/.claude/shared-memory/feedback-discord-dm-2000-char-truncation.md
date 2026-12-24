---
count: 2
name: feedback-discord-dm-2000-char-truncation
description: discord-dm.mjs は 2000 文字を超える本文を分割せず「…(以下省略)」で切って delivered:true を返す。長い引継ぎ DM は 1900 字以下に分けて送り、読み返して末尾を確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: 900e7aac-1e80-4d7e-a3e3-4134bba6b268
  modified: 2026-10-23T09:43:08.943Z
---

2026-10-23 ファインスティール引継ぎ DM（約2,700字）を `discord-dm.mjs 白川絵美 --body-file` で送ったら、届いたのは 2000 字で「…(以下省略)」になり、末尾の資料リンクが欠けた。戻り値は `delivered:true` のままだった。続きを別送して補った。

cr-PC で `drive-share.mjs` を使う時は既定の鍵パス（Downloads/CLAUDE.md配布/aujust-sales-automation/.gcp/sheets-sa.json）が無く ENOENT。`GOOGLE_SA_KEY=$HOME/.claude/keys/aujust-sheets-reader.json` を付ければ共有できる。

宛先は姓だけだと `RECIPIENT_UNRESOLVED` になる（2026-10-23「澤山」で失敗）。フルネームを全角スペース区切りで渡す: 「澤山　貴俊」（id 958259895327686656・DM チャンネル 1561720652002500663）。

**Why:** delivered:true だけ見て完了と報告すると、受け手に肝心のリンクが届かない。
**How to apply:** 本文が 1900 字を超えるなら自分で区切って複数回送る。送信後は bot トークンで `/channels/{channelId}/messages?limit=N` を読み、最後の行まで届いたか確認する。恒久策は discord-dm.mjs の自動分割（未着手・orgiast-claude-rules への PR 候補）。関連 [[project-cr-pc-no-discord-desktop]]

## 索引の要約
- 長文は分けて送り読み返す・cr-PC の drive-share は GOOGLE_SA_KEY 指定
