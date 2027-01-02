---
name: feedback-mcp-npx-start-times-out-on-windows
description: MCP サーバーを npx -y で起動すると Windows では 30s CONNECT_TIMEOUT になる。グローバル導入して node 直起動に変える
metadata:
  type: feedback
---

stdio MCP サーバーの command を `npx` / args `["-y","<pkg>"]` にすると、Windows では毎セッション パッケージ解決に行くため MCP の接続上限 30 秒に間に合わず `CONNECT_TIMEOUT` で毎回落ちる。2026-09-12 に `gemini-cli`（gemini-mcp-tool）で実測。

**Why:** `-y` は「無ければ取りに行く」なので毎回ネットワーク往復が入る。接続失敗は初期化時間にも 30 秒丸ごと乗るので、VSCode 拡張の 60 秒上限を押し上げる副作用もある（[[feedback-sessionstart-hook-budget-breaks-vscode-init]]）。

**How to apply:**
- `npm i -g <pkg>` でグローバル導入し、`~/.claude.json` の該当エントリを command `node` / args `["C:\Users\<user>\AppData\Roaming\npm\node_modules\<pkg>\dist\index.js"]` に書き換える。**env（APIキー等）は必ず維持**。
- `.claude.json` は巨大なので全文置換せず、JSON パース→該当キーだけ書換→書き戻し。読めなかった時は触らない（`{}` を土台に書き戻すと設定が消える）。
- 検証は initialize ハンドシェイクを直接投げて秒数を測る（`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}` を stdin に1行）。実測 30s → 0.44s。
- 「MCP が繋がった」は「ツールが動く」の証拠ではない: [[feedback-mcp-connected-is-not-proof-of-working-tool]]
