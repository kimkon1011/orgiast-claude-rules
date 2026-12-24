---
name: verify-claude-code-slow-measure-hooks-first
description: 「Claude Code が重い」は settings.json の hook を1本ずつ実測する。2026-09-30 の主犯は session-claim-collision.mjs（PreToolUse 毎回 98MB 走査・6.5〜26秒）
metadata:
  node_type: memory
  type: feedback
  originSessionId: c553beb4-7f4f-4e31-b955-329f17e12a89
  modified: 2026-10-02T02:05:24.712Z
---

「Claude Code がめちゃめちゃ重い」と言われたら、推測せず settings.json の hooks を event ごとに stdin 模擬入力で spawnSync して1本ずつ ms 計測する（UserPromptSubmit / PreToolUse:Bash / Stop）。

**Why:** 2026-09-30 kim-PC で実測。PreToolUse(Bash/Edit/Write) に登録された session-claim-collision.mjs が、呼ばれるたびに直近8hの transcript 28本/98MB を全行 JSON.parse しており 1回 6.5〜26秒。register-hooks.mjs のコメントには「latch で1セッション1回」とあったが実装が無かった。CPU100%・claude 20プロセス常駐も重なり pwsh 系 hook は 15〜52秒。latch + マーカー行だけ parse で 0.16秒に。
**How to apply:** 計測スクリプトの型は scratchpad/hooktime.mjs（settings.hooks[ev] を回して spawnSync）。改善後は同じ session_id で2回叩いて latch が効くことを確認。hook 本体の書き換えは classifier が Self-Modification で拒否するので、パッチを scratchpad に置き `node --check` を通してから kim に1行実行を渡す。関連: [[feedback-classifier-coexistence-bash-rules]]
