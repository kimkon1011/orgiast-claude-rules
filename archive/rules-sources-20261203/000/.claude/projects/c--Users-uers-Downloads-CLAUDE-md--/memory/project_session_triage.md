---
name: project-session-triage
description: セッション未完了トリアージ tools/session-triage.mjs（/session-triage skill・夜間prerender）で「途中で止まっているセッション」を発掘する
metadata: 
  node_type: memory
  type: project
  originSessionId: cb4a9fd8-7d34-493f-81b7-3c9e6f053805
  modified: 2026-08-16T06:59:53.781Z
---

Claude Code のセッションが埋もれて「どれが途中か分からない」問題への恒久対策（2026-08-16 構築）。

- 実体: `orgiast-claude-rules/tools/session-triage.mjs`（commit 50f590f）。transcript の先頭64KiB/末尾256KiBだけ読むので71本を0.2秒、トークン消費ゼロ
- **入口は「打たない」**: SessionStart フック `~/.claude/hooks/session-triage-hook.ps1`（settings.json 登録済・実測0.65s・20時間ガードで1日1回）が🔴上位5件を自動注入する。kim は「いちいち覚えてやってられない」ので**打たせる設計にしない**
- 手動入口: `/session-triage` skill（`~/.claude/skills/session-triage/SKILL.md`）。まず夜間prerender `~/.claude/session-triage.md` を読み、24h以上古い時だけ再生成
- 二次判定: `--llm` で **groq→openrouter→gemini** のフォールバック連鎖。完了/未完了の verdict と「次の1アクション」を返す

**実測でハマった2点（再発したらここを見る）**:
1. **Groq無料枠は日次TPD 100k で死ぬ**。20件中17件が429で落ちたのに、スクリプトが catch で握り潰して `LLM:不明(0)` と表示していた＝**judgeが効いていないのに効いて見える**最悪の状態だった。→ フォールバック連鎖＋失敗件数の明示で解決。[[feedback_test_under_real_runtime_conditions]]
2. **judge プロンプトは「不明」の逃げ道を塞がないと機能しない**。判定を委ねる書き方だと verdict=不明/confidence=0 を連発する。「不明は末尾テキストが空の時だけ」「必ず二択・confidence 60以上」と明示して初めて実用になった
3. `agent-*.jsonl` はサブエージェントなのに **projects 直下に置かれ、中身の sessionId が親と同一**。ファイル名基準にしないと同じセッションが3重に出る

関連: [[project_cost_work_loop]]（同じくローカル走査＋安いAI委譲）、[[feedback_codex_for_coding]]（実装はCodex委譲、verifyはClaude）

## 索引の要約
- session-triage.mjs+夜間prerender
