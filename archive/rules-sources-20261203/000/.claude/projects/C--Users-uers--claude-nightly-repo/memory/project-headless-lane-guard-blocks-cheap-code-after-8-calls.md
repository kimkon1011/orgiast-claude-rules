---
name: headless-lane-guard-blocks-cheap-code-after-8-calls
description: ヘッドレス autopilot で Codex 無人枠が切れた周は、直接ツール呼び出し 8 回を超えると lane-guard が cheap-code 直叩き・Agent(sonnet)・Monitor まで全部拒否し、委譲先が消える（2026-10-19 実害）
metadata:
  node_type: memory
  type: project
  originSessionId: 9cad120d-a9f3-423d-a637-43ba9d7dd57f
  modified: 2026-10-18T21:14:38.108Z
---

2026-10-19 06:20 JST の autopilot tick（目的: 夜間バッチ失敗の手動対応）で、codex-do は `unattended_budget`（exit 75・10/20 0:00 まで保留）、その後の `cheap-code.mjs --provider deepseek` 直叩きは pretooluse-lane-guard に「Codex は生きている」で拒否、`Agent(model:sonnet)` は §1.17 hook に拒否された。lane-guard は `~/.claude/session-lane/<session>.json` の toolCalls が `lane-guard.json` の blockAt（既定 8）以上になると、delegated 正規表現（codex-do / llm-ask / autopilot-tick / lane-doctor / pr-merge / batch-*）と read-only/git 分類と memory・scratchpad・.md 編集以外を全部 deny する。codex-do 自身は `codex_cooldown` のときだけ代替バックエンドへ回り、`unattended_budget` では回らない。

**Why:** 調査で先に 8 回叩いてしまうと、無人枠切れの周は実装経路がゼロになり noop で終わる。前周（10/19 04:51）に cheap-code deepseek が動いたのは呼び出し回数が閾値未満だったから。

**How to apply:** ヘッドレス tick で Codex 無人枠が切れている可能性がある日は、pre の直後に `codex-do --origin unattended` を dry に1回当てて exit 75 なら、調査を 5 回以内に抑えて **先に** `cheap-code.mjs --provider deepseek --prompt-file … --cwd …` を起動する。間に合わなかった周は `post --noop --next-delay <0時までの秒数>` で次周を 0 時過ぎに遅らせる（noop の連続を 1 で止める）。関連: [[feedback-codex-do-no-help-flag-launches-codex]] [[project-headless-autopilot-test-run-blocked-when-codex-cooldown]]
