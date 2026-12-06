---
name: feedback-codex-fallback-timeout-env
description: Codex 上限中に codex-do の代替AIが120/200秒で打ち切られ続ける時は CODEX_DO_GEMINI_TIMEOUT_SECS=1500 を付けて再実行すると通る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3b36b449-48c7-4da4-88f2-2fd4f8cdb573
  modified: 2026-11-09T14:38:21.561Z
---

Codex が usage_limit クールダウン中だと codex-do.mjs は deepseek → cheap-code:deepseek → gemini-cli へ回すが、全員が「直近 timeout で冷却中」だと末尾以外は COOLING_PROBE_TIMEOUT_SECS=120、末尾の gemini-cli も backendSpecificTimeoutSecs の 200 秒しか貰えず、`--timeout 1800` を付けても打ち切られる（短い予算→timeout→冷却継続の循環）。
`CODEX_DO_GEMINI_TIMEOUT_SECS=1500 CODEX_DO_DEEPSEEK_TIMEOUT_SECS=1500 node tools/codex-do.mjs ...` で再実行すると gemini-cli が完走しコミットまで行った（2026-11-09 実測、セッション 3b36b449、PR #1801）。

**Why:** 2026-11-09、期限タイトル修正の委譲が exit 124 で2回失敗し、原因が持ち時間の上限だった。
**How to apply:** codex-do が「冷却中」「120 秒でタイムアウト」「200 秒で応答を終えなかった」で全滅したら、同じ指示を上の環境変数付きで1回だけ再実行する。恒久的には codex-do の冷却循環そのものを直す目的で別セッションを立てる。関連: [[feedback-codex-delegation]]
