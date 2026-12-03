---
name: feedback-unattended-codex-budget-precheck
description: 無人の毎時セッションで codex-do を使う前に Codex 無人枠の残りを確認する。枠切れ時の代替 openrouter-code は成功率 0/20
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5f765b33-ed70-470c-8339-880b89ae2176
  modified: 2026-11-25T22:28:49.150Z
  count: 2
---

無人の毎時セッションで実装を Codex に渡す前に、Codex 無人枠（日次の件数上限、0:00 JST に回復）が残っているかを確認する。
2026-11-22 17:1x の実測: 無人枠 9/8 件で上限超過 → codex-do が openrouter-code（qwen3-coder、直近成功 0/20）へ代替。deepseek と glm は冷却中、gemini は予算ガードの stop、cursor は無効化されていた。

2026-11-26 07:1x 再発: 無人枠 8/8 で同じく代替へ回り、qwen（openrouter-code / deepseek 経由）は glob ツールの承認待ちで止まって 180 秒で打ち切られた。続けて node-pty の AttachConsole failed で落ち、さらにバックグラウンド実行の上限 600 秒で kill されて成果ゼロ。lane-doctor --probe の「codex ✅」は認証の生存を見ているだけで、無人枠の残りは見ていない。

**Why:** 代替が成功しない見込みのまま走らせると、時間と従量課金だけを使い、成果は出ない。
**How to apply:** codex-do の出力に `unattended_budget` が出たら、すぐ止める。指示書を残し、kim-inbox info に「0:00 以降に再実行」と積む。日中の無人セッションでは、実装の要らない目的（確認・照合）を優先して選ぶ。関連: [[project_lane_guard_budget_misjudge]] [[feedback_unattended_next_session_edit_denied]]
