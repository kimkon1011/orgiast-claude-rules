---
name: feedback_mcp_connected_does_not_mean_tools_work
description: MCP が Connected でもツールは死んでいることがある。疎通確認は必ず tools/call を1回実叩きする
metadata:
  type: feedback
---

`claude mcp list` の ✔ Connected は「stdio サーバのプロセスが起動して initialize に応答した」以上の意味を持たない。
サーバが内部で外部CLIを spawn する型（gemini/codex ラッパ等）は、**そのCLIが解決できなくても Connected と表示される**。
2026-08-30 実測: MCP `gemini-cli` は Connected のまま全ツール呼び出しが `spawn gemini ENOENT` で失敗し続けていた
（`@choplin/mcp-gemini-cli` が shell なしで `spawn("gemini")` を呼ぶが、Windows の npm bin は `gemini.cmd` と sh shim
しか無く CreateProcess が解決できない。`--allow-npx` のフォールバックも `spawn("npx")` で同じ理由で死ぬ）。
結果、§1.18 が指示する長文脈・検索の委譲先が**黙って消え**、その分が Opus に戻って委譲率を下げていた。

**Why:** 起動の成否と機能の成否が別レイヤーなのに、表示は起動側しか見ていない。委譲先の静かな死は
コスト指標にしか現れず、失敗として通知されない（[[feedback_distributed_tooling_silent_noop]] と同型）。

**How to apply:**
- MCP を直したと言う前に **tools/call を1回実叩きして応答本文を見る**。`mcp list` と `mcp get` だけで完了報告しない。
- セッション内で MCP 設定を変えても**新しいツールは再起動まで現れない**。その場で検証するには自前の stdio JSON-RPC
  ハーネス（initialize → notifications/initialized → tools/list → tools/call）でサーバを直接叩く。
- 設定を直したら**自己修復側（`tools/register-hooks.mjs` / `tools/tool-adoption-check.mjs` の `ensureGeminiMcp`）も
  同時に直す**。片方だけだと次回実行で旧設定へ巻き戻る（[[feedback_self_heal_chain_must_not_be_circular]]）。
- 自己修復の一致判定は「完全一致」にしない。`command` を固定で要求すると、より速い正当な形
  （`node` + パッケージの絶対パス。npx コールドスタート由来の CONNECT_TIMEOUT を避けられる）を毎回上書きしてしまう。
