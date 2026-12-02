---
name: platform-meishi-order-needs-playwright-tree
description: "tools/meishi-order.mjs の order は playwright-core が必要。auto-session-tree には無く「Cannot find package 'playwright-core'」で落ちる。check/apply は HTTP 実装なので playwright 不要でどこでも動く。order は C:\\Users\\uers\\orgiast-main 等の playwright-core があるツリーから実行する"
metadata:
  node_type: memory
  type: reference
  originSessionId: c90c8a8a-5726-49d5-954d-dbafea7a8966
  modified: 2026-10-11T15:39:44.559Z
---

# 名刺発注CLIの order は playwright-core が要る（実行ツリーを選ぶ）

`tools/meishi-order.mjs` の 3 コマンドは必要環境が違う（2026-10-12 実測）。

- **check**（名刺の登録内容・申請中・履歴の表示）と **apply**（申請）は HTTP クライアント実装。
  `playwright-core` を import しないので、**どのツリーからでも動く**（auto-session-tree で実測 OK）。
- **order**（注文ウィザード）だけが `await import("playwright-core")` する。
  `C:\Users\uers\.claude\auto-session-tree` には node_modules が無く
  `エラー: Cannot find package 'playwright-core' imported from …tools/meishi-order.mjs` で exit 1。

**How to apply:** `order` を実行するときは `C:\Users\uers\orgiast-main`（または `.claude\nightly-repo` /
`.claude\tools` / `wt\freee-query-tool` など `node_modules/playwright-core` を持つツリー）に
`cd`（または `git -C` ではなく実行 `cd`）してから叩く。CLI 本体はどのツリーでも同一（md5 一致を確認済み＝
バージョン差異を心配して別ツリーの CLI を探し直す必要はない）。
Chromium 本体は `%LOCALAPPDATA%\ms-playwright\chromium-*` に複数入っており、こちらは共通で使える。

関連: [[reference-orgiast-main-hourly-sync]]
