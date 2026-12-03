---
name: feedback-cheap-code-unrecognized-model-warning-harmless
description: cheap-code:deepseek の [claude-code:unrecognized_model] は無害な警告。故障原因は大型タスクの timeout
metadata:
  type: feedback
---
cheap-code:deepseek の stderr に出る [claude-code:unrecognized_model] {"model":"deepseek/deepseek-v4-flash"} は警告行だけで、最小タスクは直接起動・codex-do cheap-first 経由とも exit0 で答えを返す（2026-11-23 23時実測・約33秒）。

**Why:** 11/23 に「モデル指定が原因」と誤診断して修正TODOを積んだが、実際の失敗は棚卸し3分類のような大型タスクが 120/720 秒で timeout したもの。

**How to apply:** cheap レーン故障を疑ったら、まず printf で PONG だけ返す指示書を作って cheap-code.mjs --provider deepseek --prompt-file で生存確認する。生きていれば大型タスクは Codex に回すか分割する。lane-repair-log は lane-health.json に載っているレーンしか記録できない。関連 [[feedback-cheap-ai-down-fix-immediately]]

## 索引の要約
- 本当の原因は大型タスクの timeout。PONG で生存確認（2026-11-23）
