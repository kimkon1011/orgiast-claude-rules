---
name: feedback-distributed-hooks-never-registered-on-windows
description: 配布ルールが別PCで守られない真因は「hookファイルは同期されるが settings.json への登録が install 時のまま」。ルール文とhook実装だけ書いても効かない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4e15934f-f7e8-4e33-a54d-8cee84121f09
  modified: 2026-08-18T12:22:17.481Z
---

配布した規律（Fable5禁止・実装はCodex・夜間バッチ・セッション分割）が他アカウントのPCで**一度も実行されていなかった**。ルール文が読まれていないのではなく、**強制するhookがそのPCの settings.json に登録されていなかった**。

実測した3層の穴（2026-08-18）:
1. `tools/onboarding-sync.ps1`（Windows PCが毎日走らせる実体）は hook スクリプトの**ファイルだけ**更新し、`register-hooks.mjs` を呼ばない。`.mjs` 版（mac/新規PC）は呼んでいた。→ **install 後に追加した hook は既存 Windows PC に永久に届かない**。
2. その結果 `session-purpose-gate.mjs` は register-hooks.mjs に書いてあるのに実機 settings.json に無く、一度も動いていなかった。`batch-enqueue.mjs`（夜間バッチ）はどこからも呼ばれず＝誰も提案しないので永久に未使用。
3. PreToolUse の matcher が `Write|Edit|MultiEdit` だけで `Agent` を見ていない → 「実装をSonnetサブエージェントに投げる」「`model:"fable"`」は全ガードを素通り。Fable5 は事後集計にしか登場せずブロックが存在しなかった。

さらに `delegation-gate.mjs` に `if (/codex/i.test(prompt)) exit(0)` があり、**プロンプトに codex の語が入るだけでゲート全体が無効化**されていた（「Codex使ってる？」で自己無効化）。

**Why:** 「ルールを書く」「hookを実装する」と「そのPCで実際に発火する」は別問題。配布物は *有効化されたか* を機械的に検証しないと、ルールだけが増えて挙動が変わらない。ハードな強制が無い規約は守られないと考える（別PCは Fable5 を使い、実装を従量Sonnetに流していた）。

**How to apply:**
- 新しい hook を追加したら「既存PCに登録される経路があるか」を必ず確認する。日次同期スクリプトから `register-hooks --hooks-only` を呼ぶ（Windows/mac 両方の同期実装を揃える）。
- SessionStart に **必須hookの棚卸し＋欠落なら自動再登録**（`hook-selfcheck.mjs`）を置く。監視だけでなく自己修復まで。
- 禁止事項（Fable5等）は集計でなく **PreToolUse の deny** で止める。`Agent|Task` も matcher に入れる（サブエージェント経由が抜け道）。
- ゲートのバイパス条件は「語が含まれる」で作らない。宣言タグ（`[委譲判定]`）のような明示的なものだけにする。
- 施策の「未使用」を数値で可視化する（Kimi/Groq/Gemini/夜間キューの直近7日使用回数0なら⚠️）。使われていない施策は存在しないのと同じ。

関連: [[feedback_delegation_gate_enforcement]] [[feedback_sonnet_as_default]] [[feedback_test_under_real_runtime_conditions]] [[project_cost_work_loop]] [[feedback_distributed_script_cache_and_versioning]]
