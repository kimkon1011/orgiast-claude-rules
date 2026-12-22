---
status: PROMOTE
count: 7
name: codex-do-no-fallback-still-cheap-first
description: codex-do の --no-fallback を付けても cheap-first で cheap-code:deepseek が先に起動する。秘密を扱う委譲は CODEX_DO_CHEAP_FIRST=0 を付ける
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8942fc39-94f3-44d7-bfc0-c2c4c136feed
  modified: 2026-11-18T13:44:03.642Z
---

2026-11-18 015 で実測: `codex-do.mjs --no-fallback` を付けても「cheap-first」が働き、cheap-code:deepseek（OpenRouter）が先に起動した。--no-fallback が止めるのは Codex が失敗した後の代替だけで、Codex より前に安いAIを試す動作は止まらない。

**Why:** 管理者 から「秘密値を扱う作業は deepseek へ渡さない」と指示されていた作業で、この経路に約1分流れた（すぐに止めた）。

**How to apply:** パスワード・Cookie など秘密値を扱う委譲や、Codex 本体に限定したい委譲は `CODEX_DO_CHEAP_FIRST=0 node tools/codex-do.mjs ... --no-fallback` で起動する。出力の1行目が `executor=codex` であることを確認する。lane-guard が直接実行を止めたときも、この起動は許可される。
