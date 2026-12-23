---
name: project_codex_probe_false_inconclusive
description: lane-doctor --probe が Codex の PONG 応答を probe_inconclusive と誤判定し実装順から外していた（2026-11-20 原因確定・修正 branch fix/codex-probe-viachain）
metadata:
  node_type: memory
  type: project
  originSessionId: 28d73c7c-8dfb-4b48-a663-ff9bfbc086c8
  modified: 2026-11-25T06:47:44.520Z
---

2026-11-20 無人セッションで確定。Codex は手で再現すると `PONG.` と答えるのに `codex ❌(probe_inconclusive)` だった。
原因2点: (1) runProbe が `--cwd <配布リポ自身>` で点検し、リポの未コミット408件を codex-do が今回の変更として diffstat 出力 → app-llm-cost-gate が既存差分で ⛔ → exit 3。(2) `probeViaChain` が Codex の指示文復唱（禁止事項の「Gemini・Groq・DeepSeek」）と diffstat のファイル名（gemini-*.mjs）で別レーン経由と判定。
修正: worktree `~/.claude/wt-codex-probe-viachain`（branch fix/codex-probe-viachain）。点検 cwd を laneProbeWorkDir に、codex のときだけ user〜codex 復唱ブロックと diffstat 行を判定から除外。

2026-11-20 23時 追記: viaChain の誤判定は main の stripCodexPromptEcho で解決済み（nightly-repo には反映、fix/codex-probe-viachain は未コミットのまま不要の可能性）。ただし `C:\Users\uers\orgiast-claude-rules` は 10/23 の古いブランチ（未コミット2135件）のままなので、そこの lane-doctor を使うと今でも誤判定する。同じ日の codex 停止の正体は codex-do の無人日次枠（unattended_budget、0:00 JST 回復、exit 75）で、障害ではない。lane-health の until は 03:49 と約4時間長く出る（未修正・夜間 Codex 候補）。

**Why:** codex が停止扱いだと implementOrder が deepseek/openrouter だけになり、差分0件で「コミットしました」と報告する代替レーンに実装が流れる（[[project_lane_disabled_expired_relapse]]）。
**How to apply:** 「codex ❌ probe_inconclusive」を見たら、まず手で PONG 点検を再現し生出力で判定する。lane-health の表示だけで Codex 停止と断定しない。修正の着地後は lane-doctor --probe で codex ✅ を確認してこの memory を更新する。

2026-11-25 追記: 再確認。lane-health の codex は quota_wait（本物の利用上限）で誤判定は再発していない。補強の作業ツリー `~/.claude/wt-codex-probe-cwd`（点検 cwd を隔離フォルダへ・未コミット）は Windows テスト 57件中2件失敗で未完成のまま残置（削除は kim 許可待ち扱い・着地不要の見込み）。

2026-11-21 追記: codex の実呼び出し確認は `codex-do --review --no-fallback` で行う。--review なしの疎通指示は implement 扱いになり、変更なし(no_changes)で失敗判定・cheap-first の別AIへ流れて codex 本体の生死が分からない（実測 d85f0043）。
