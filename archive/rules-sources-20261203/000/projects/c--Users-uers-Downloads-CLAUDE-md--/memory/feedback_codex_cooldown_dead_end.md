---
name: feedback_codex_cooldown_dead_end
description: Codex上限中は codex-do が代替AIへ回さず exit75 保留で終わり、lane-guard は Sonnet サブエージェントも止める＝実装レーンが全滅する。未修正(2026-10-10)
metadata:
  type: feedback
---

Codex が利用上限（codex-cooldown.json）の間、`tools/codex-do.mjs` は implement/verify を **deepseek/glm/gemini-cli へフォールバックせず** `codex_cooldown` で exit 75 保留にする（`lib/executor-gate.mjs` decideCodexGate → codex-do.mjs:609）。lane-doctor は implementOrder=deepseek,glm,gemini-cli を返すのに使われない。さらに `pretooluse-lane-guard` は「Codex は生きている」と古い判定で Sonnet サブエージェントの Bash を拒否し、サブエージェントは [LANE-OK] を親からの指示として受け付けない（正しい挙動）。結果、実装を任せられるレーンが全部止まり、監督本体が [LANE-FALLBACK] で実装するしかなかった。
また上限に当たる直前の実行では、フォールバックした deepseek（qwen CLI）が `--cwd` の共有ツリー（orgiast-main）を直接書き換えた。

**Why:** 2026-10-10 autopilot 修正（PR #692）で実測。Codex 上限は 10/14 まで。
**How to apply:** codex-do には必ず **自分専用の worktree を --cwd** で渡す（共有ツリーを渡さない）。Codex が休止中なら、codex-do が保留を返した時点で、[LANE-FALLBACK] として本体実装するか、この不具合を先に直す（休止中は fallback チェーンへ回す／lane-guard は codex-cooldown を見る）。恒久修正は未実施なので次の目的候補。関連 [[feedback_autopilot_done_needs_real_outcome]]
