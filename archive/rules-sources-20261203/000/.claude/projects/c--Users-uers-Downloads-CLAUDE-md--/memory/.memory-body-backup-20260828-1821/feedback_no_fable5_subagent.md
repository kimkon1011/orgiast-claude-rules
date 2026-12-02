---
name: feedback-no-fable5-subagent
description: Fable5 (model:"fable" / claude-fable-5) は全用途で使用中止。別課金がかかる
metadata:
  type: feedback
---

**Fable5 (`claude-fable-5` / `model: "fable"`) は全用途で使用中止**。サブエージェント/委譲だけでなく、直接呼び出し / API 経由 / SDK 経由すべて禁止。既定(親モデル継承)/Sonnet/Opus/Haiku/Codex（[[feedback-codex-for-coding]]）で代替する。

**Why:** 2026-07-13 kim 指示「Fable5 はもう使わないように。別料金がかかるので」。Fable5/Mythos は上位ティアで追加課金が発生する。営業アプリ改善で Fable5 サブエージェントを多用していたが、コスト理由で停止。2026-06-06 スコープを「サブエージェント限定」→「全用途」に拡張（kim 明示指示）、ONBOARDING §1.16 に反映済み。

**実発生源は「セッション固定モデル」だった（2026-08-20 実測・最重要）**: 直近7日の Fable5 出力 539k tok は
**単一セッション** `f4748d69-fba3-4ec3-8b97-c9c513a5987f` から出ていた。2026-07-10 07:59 に
`/model claude-fable-5[1m]` が実行され、**そのセッションのモデルが解除されないまま 08-18 まで使われ続けた**
（7/10以降の累計 891k tok）。`~/.claude/settings.json` の `"model": "opus"` は**セッション内の `/model` 選択を上書きしない**し、
`model-agent-guard.mjs`(PreToolUse) は `Agent`/`Task` の `model` しか見ないので**メインループには一切効かない**。
＝禁止事項の集計 🚨 が毎日出ていたのに、**どのセッションが原因かを出していなかったので何日も放置された**。

**hook は自分のセッションのモデルを自己検出できる**: hook の stdin には `transcript_path` が渡る
（`tools/verify-before-done-detector.mjs` が既に使用）。よって「ホスト側のモデル選択は hook では検知できない」は誤り。
`tools/fable-session-guard.mjs`（PR #36 / squash `6959e65`）が UserPromptSubmit と SessionStart で
**transcript の末尾 256KB だけ**を読み、最新の `message.model` が fable なら警告を context 注入する
（transcript は実物 58MB あるので全読み禁止）。user 明示指定の例外は既存 `~/.claude/fable-allow.json` を読むだけにして二重実装しない。
`cost-work-loop.mjs` の 🚨 にも**発生元セッションIDと最終検出日時**を載せた。

**モデル違反の発生源の割り方（再利用可能な診断）**: `~/.claude/projects/**/*.jsonl` を走査し
`message.model` が該当するものを `message.usage.output_tokens` で **transcript 単位に集計**すると、
どのセッション由来かが1発で出る。行ごとの `timestamp` で期間を絞る（ファイル mtime だと長寿命セッションの全履歴を誤集計する）。
なお `/model` 選択の**永続先はディスク上に見つからない**（`~/.claude.json` / `~/.claude/*.json` / VSCode `state.vscdb` を確認）
＝外から書き換えて止める対象は無く、検知して人に切り替えさせるのが唯一の手段。

**How to apply:** 
- `Agent`/`Task` 呼び出しで `model:"fable"` を指定しない
- SDK / API 呼び出しで `claude-fable-5` を model 名に入れない
- 委譲時は model 省略(親継承) か `model:"sonnet"` / `model:"opus"`
- 設計・横断調査は Sonnet/Opus、コーディングは [[feedback-codex-for-coding]] に従い Codex
- 過去に Fable5 で構築した資産（施工手順書ジェネレーター等）はそのまま残す（新規タスクの選択肢からのみ除外）
- ユーザーが明示的に「Fable5で」と今後言った場合のみ例外
- **長寿命セッションを resume する時は、そのセッションのモデルを疑う**。`/model` の選択はセッションに張り付き、既定モデル設定では戻らない
- 禁止事項の警告は**数字だけでなく発生元(セッションID)まで出す**。行動できない警告は放置される

関連: [[feedback-token-efficiency]] / [[feedback-api-cost-optimization]] / [[feedback-codex-for-coding]]
