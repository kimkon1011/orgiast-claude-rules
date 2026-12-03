---
name: lane-repair-check-duplicate-before-delegate
description: SessionStart の 🛑 レーン修復は同時に起動した全セッションに出るため、Codex へ渡す前に同じ修正の branch/PR が既にないか確認する
metadata:
  node_type: memory
  type: feedback
  originSessionId: e56dcc4b-b49e-4f02-81c5-baef357c7845
  modified: 2026-11-06T00:50:34.131Z
---

SessionStart の「🛑 安価AIレーン停止 → 最優先で修復」は、同時に開いている全セッションに同じ文言で注入される。2026-11-06 の gemini missing_key では、2つのセッションが同じ修正を別々に Codex へ渡し、片方の PR #1615 が先に出て、もう片方の作業が無駄になった。

**Why:** この修復の目的は session-claims のフィルタを通らずに決まるため、並行セッションでの重複着手を防ぐ仕組みが働かない。

**How to apply:** レーン修復を Codex へ渡す前に、次の3つを1回ずつ確認する。重複していたら相手の PR に譲る。
- `git -C ~/.claude/nightly-repo branch -a | grep -i <lane>`
- `gh pr list --repo kimkon1011/orgiast-claude-rules --search <lane> --state open`
- `git worktree list`

結果（2026-11-06）: PR #1615 が着地済み（mergeCommit f10924d9）。gemini が missing_key でも OpenRouter（google/<既定geminiモデル>）へ自動で振り替わり、repairFirst は required=false になる。作業用014 で実測確認済み。今後 `missing_key:gemini` の 🛑 が再び出たら、OpenRouter レーンが落ちていないかを先に確認する（振り替えは OpenRouter が生きているときだけ効く）。

関連: [[solve-gate-deadlocks-in-place]]
