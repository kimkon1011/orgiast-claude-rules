---
name: feedback-delegation-gate-enforcement
description: 委譲規律の強制点は「実装を書く瞬間」ではなく「依頼を受けた瞬間(UserPromptSubmit)」。宣言を出力させて意思決定を監査可能にする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9cdac02d-6279-48ff-9f67-ebdcec8ca23c
  modified: 2026-08-17T11:13:46.839Z
---

行動を変える hook は**意思決定より前**に発火させ、かつ**出力を要求**する。事後の受動的リマインドは効かない。

**Why:** §1.18（実装はCodexへ委譲）を CLAUDE.md にも hook にも書いていたのに実測 **委譲率0% / Opus85% / 1セッション出力775k tok** だった（2026-08-17）。真因は2つ、どちらも「書いてあるのに守られない」典型:

1. **強制点が遅すぎた** — `pretooluse-delegation-warn.ps1` は PreToolUse(Write|Edit) で警告していた。その時点で実装は既に監督の頭の中で生成済み＝**高いトークンは消費済みで手遅れ**。「今から委譲を」と言われても捨てるしかないので無視される。
2. **除外が広すぎた** — `\tools\` `\.claude\` `.md` を除外しており、自作ツール・hook・ルールという**実際の作業場所の大半が対象外**だった。
3. （副因）サイズを見ずに毎回警告していた＝ノイズ化して無視を学習させていた。

**How to apply:**
- 強制点は **UserPromptSubmit**（`~/.claude/hooks/delegation-gate.ps1`, 配布は `tools/delegation-gate.{ps1,mjs}`）。実装依頼キーワードを検知し、**応答冒頭で `[委譲判定] 実装=Codex(理由…)` / `自分で実施(理由…)` を1行宣言させる**。受動的な注意書きではなく「毎回1行を出力させる」ことで意思決定が user から見えて監査可能になる＝これが効く仕組み。
- 純粋な質問・雑談・`codex` 明示済みでは黙る（ノイズにすると無視される）。**警告のみ・絶対にブロックしない**（[[feedback_no_coercive_distribution_design]] の §1.1上限）。
- PreToolUse 側は **60行/2500文字未満は黙る**サイズ感知に。警告は「まとまった実装」に限ると信用される。
- 一般則: 「ルールに書いたのに守られない」時は、文面を強くするのではなく**発火点が意思決定の後になっていないか**を疑う。
- セッションを閉じる時は `/session-close`（成果要約→commit/PR→memory→残TODO→次セッション用テンプレ→`/clear`促し）。1セッション=1目的の担保は [[feedback_split_sessions_per_task]]。

**2026-08-20 追記（夜間判定 §2.8.1 も同じ形で強制した / PR #28 `ec26c85`）:**
- 同じ「宣言を出力させる」型を夜間バッチ判定にも適用。夜間トリガー（20件以上 or 一括生成/全件/バックフィル/エンリッチ/棚卸し/再生成）で **応答冒頭に `**[夜間判定]** 夜間バッチ(半額・翌朝03:00) …` / `即時実行（理由…）` を1行宣言**させる。急ぎ表明（今すぐ/至急/今日中 等）を検知したら即時側で宣言させ `batch-enqueue` は推奨しない。プロンプトに既に `[夜間判定]` があれば再注入しない。
- **実際の強制点は `tools/cost-routing-gate.mjs`。`delegation-gate.{ps1,mjs}` は既にどの settings.json にも登録されていない旧実装**（このPCの UserPromptSubmit には cost-routing-gate.mjs だけが載っている）。上の「How to apply」に書いた delegation-gate は歴史的記述で、**触るべきファイルを間違えると1行も発火しない**。hook を直す前に必ず `settings.json` の登録コマンドを実際に読んで発火しているファイルを特定する。
- 全PCへの配布は `onboarding-sync.mjs` の `git pull --ff-only`（tools/ ディレクトリ丸ごと）なので配布リストの更新は不要。ただし**ローカルに未コミット変更やローカル専用コミットがあるPCでは pull が abort し、tools の配布だけが静かに止まる**（このPCが実際にその状態＝ローカル main が origin と diverge）。hook 登録は続行するので気付きにくい。→ [[feedback_shared_worktree_parallel_sessions]] [[feedback_distributed_tooling_silent_noop]]

関連: [[feedback_codex_for_coding]] [[feedback_sonnet_as_default]] [[project_cost_work_loop]]
検証したこと: 発火4ケース + PreToolUse 7ケース + installer登録3ケース(追加/冪等/既存保持) を実行、.ps1と.mjsの注入文面をバイト単位で一致確認、BOM/改行/JSON妥当性、配布rawURLをcurl検証。
