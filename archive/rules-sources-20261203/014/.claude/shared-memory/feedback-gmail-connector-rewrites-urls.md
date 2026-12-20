---
count: 2
name: feedback-gmail-connector-rewrites-urls
description: claude.ai の Gmail コネクタは create_draft/update_draft の保存時に本文の URL を google.com/url?q= の転送URLに書き換える。URL入りの社外メールは Gmail API 直（gmail-draft.mjs / GHA DWD）で作る（2026-10-18 実測）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3052aef2-f3b8-4527-aceb-de745c0a9538
  modified: 2026-10-18T01:26:09.816Z
---

claude.ai の Gmail コネクタ（mcp__claude_ai_Gmail__create_draft / update_draft）で下書きを保存すると、本文中の URL がすべて `https://www.google.com/url?q=<元URL>&source=gmail&ust=<作成+24h>&sa=E` に書き換わる。
- body（プレーンテキスト）で渡した場合は、表示文字列まで転送URLになる。Meet の URL は「…ovw-fhqf-trn&source=gmail&ust=…」に壊れた。
- htmlBody で `<a href>` を明示しても、href と text/plain 側が書き換わる。
- format=RAW で読み戻すと、生 MIME の text/plain・text/html の両方に入っている。表示上の問題ではない。

**Why:** 2026-10-18、メディカルジャパン東京のフォローメール2通（Nico・日本通信ネットワーク）の下書きで発生した。管理者 がスマホで見つけて「なぜ google.com/url?q= がつくのか、ルール化して」と指示した。最初は「スマホでコピーして貼り戻したから」と誤診した。ust がちょうど作成時刻＋24h だったことと、管理者 が触っていない下書きでも起きていたことから、コネクタ側の書き換えと確定した。
**How to apply:** URL を含む社外宛メールは、コネクタで下書き・送信しない。`tools/gmail-draft.mjs`（DWD）で作る。SA 鍵の無い cr-PC では aujust リポジトリの GHA 経路（[[project-cr-pc-gmail-read-via-gha-secret]]）を使う。シークレット GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON は **base64** なので、復号してから JSON.parse する（JSON 直読みで1回失敗した）。全社向けには送信前ゲート gmail-connector-url-gate を orgiast-claude-rules へ PR 中。メール本文の確認は get_draft の RAW で行う。

## 索引の要約
- URL入りの社外メールは gmail-draft.mjs / GHA DWD で作る・確認は RAW・GHA の SA シークレットは base64
