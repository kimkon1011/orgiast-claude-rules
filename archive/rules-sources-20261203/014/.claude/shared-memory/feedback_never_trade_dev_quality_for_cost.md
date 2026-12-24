---
name: feedback-never-trade-dev-quality-for-cost
description: コスト削減は開発クオリティを下げてはならない(kim 2026-08-26)。安くする変更は「品質が落ちていない実測」とセットで初めて採用してよい
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a3c84aa0-74ff-4c29-9060-7e3dcbb1798d
  modified: 2026-08-26T09:56:20.681Z
---

kim 指示（2026-08-26）:「**コストはさげるけれど開発Qualityは下げたらダメだよ**」。

コスト最適化の全施策に掛かる上位制約。安さは目的ではなく、**同じ品質をより安く出す**のが目的。

**Why:** コスト削減は指標が単純（$・トークン）で進捗が見えやすいのに対し、品質劣化は遅れて・分散して現れる。
放っておくと「数字は良くなったが成果物が悪くなった」に着地する。実際 Anthropic の cost cookbook でも、
`sonnet·low` まで下げた時点で 10/10 → 9/10, 8/10 と崩れ、`haiku` では 7/10, 4/10 まで落ちている
（[[reference_anthropic_cost_cookbook_levers]]）。**安くする方向には必ず崖がある。**

**How to apply:**
- **安くする変更は「品質が落ちていない実測」とセットでのみ採用する。** 実測が無い節約案は提案止まりにして適用しない。
  当社の実測手段は `node tools/eval-harness.mjs --all`（カテゴリ別の成功率）。14日以上未実行だと警告が出る設計なので、
  モデルやルーティングを下げる判断の前に必ず走らせて鮮度を新しくする
- **他社・他ドメインのベンチマークを自社の開発タスクへ横流ししない。** cookbook の「opus→sonnet で 65% 安く品質維持」は
  保険金査定10件の eval であって、設計・横断調査・複数仮説の切り分けを含む開発タスクの保証ではない
- **既定（監督=Opus / 実装=Codex）を外部ベンチマークだけを根拠に変えない。** 変えるなら自社 eval の数字を出す
- **委譲は品質を下げる施策ではない。** subagent 切り出しは cookbook 実測で 78% 安く、当社の eval でも
  カテゴリによっては成功率100%が出ている。**「安くする＝弱いモデルにする」ではなく「文脈を持ち回らない構造にする」**のが本筋
- 強制層（ゲート・block）を強くする時は、**禁止した行為より楽で品質も高い正規ルートを同時に用意する**
  （[[feedback_gate_what_you_measured]]）。逃げ道を塞ぐだけだと、より雑な手段へ流れて品質が落ちる
- コスト報告をする時は、**節約額と一緒に品質の実測値を並べる**。片方だけの報告はしない

関連: [[feedback_cost_effectiveness_first]] [[feedback_api_cost_optimization]] [[feedback_model_routing_v2_empirical]]
[[feedback_llm_stub_tests_hide_prompt_defects]] [[project_cost_work_loop]]

## 追記(kim 2026-09-09): 監督の思考深度・モデルを下げるのも禁止
私が「監督出力の72%がthinking」を根拠に `~/.claude/settings.json` の `effortLevel` を high→medium に下げたところ、
kim:「**パフォーマンスは下げたらダメだって前にいったよね。徹底してルール化して**」。即 high に戻した。
- **effortLevel / thinking 予算 / 監督モデル(Opus・Fable) / 実装先(Codex) を"節約のため"に下げない。** これは§1.13 のトークン効率より上位。
- 節約は ①委譲(Claude以外へ) ②レスポンス数・ターン数の削減 ③無人ジョブを Claude に落とさない ④キャッシュ維持、で行う。
- 「thinking が多い」は削減対象ではなく監督の仕事そのもの。減らすなら"監督が扱う実装量"を減らす(委譲)。
- 機械ガード: settings.json の effortLevel を high 未満へ変える Edit/Write/Bash は PreToolUse hook で block、SessionStart で high 未満なら自動復元(tools/settings-quality-guard.mjs)。

## 索引の要約
- 安価化は品質実測と併用のみ採用
