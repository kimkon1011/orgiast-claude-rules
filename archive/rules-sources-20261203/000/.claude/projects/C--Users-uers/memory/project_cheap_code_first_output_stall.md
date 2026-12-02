---
name: project_cheap_code_first_output_stall
description: "cheap-code:deepseek の全滅の真因は unrecognized_model ではなく PR#2947 の「初回出力60秒打ち切り」。claude -p は完了まで無出力なので実作業は必ず約63秒で blocked"
metadata:
  node_type: memory
  type: project
  originSessionId: 3ce9ea9c-66d7-4939-8e6e-b00f29f16999
  modified: 2026-11-28T18:44:11.363Z
---

2026-11-29 02:xx 無人で確定。PR #2947（11/28 04:51 JST マージ）が codex-do.mjs の executeCheapCode() の deepseek に firstOutputTimeoutSecs（既定60秒・stdout だけ数える）を付けた。cheap-code の子は `claude -p`（完了まで stdout 無出力）なので、実作業は必ず 62.8〜65秒で first_output_stall→blocked。glm は監視なしで 203秒・312秒で成功実績あり。`[claude-code:unrecognized_model]` 行は無害な警告（PONG 試験で回答あり）。

**Why:** 「cheap-code は unrecognized_model で故障」という過去メモ（[[project_deadline_watch_55min_hang]] [[project_next_actions_stale_beeper_costloop_1128]]）の診断は誤り。Codex 枠切れ時に代替が全滅していた主因。
**How to apply:** 修正前の応急策は codex-do 起動時に `CODEX_DO_DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS=900`。修正指示書 Downloads/codex-briefs/cheap-code-first-output-stall.md、作業ツリー ~/.claude/wt-cheapcode-first-output（fix/cheap-code-first-output-stall）。11/29 02:4x に codex-do 起動（結果未回収・冷却中スキップ多数）。差分が無ければ Codex 回復後（05:19）に同じ指示書で再実行→Windows で node --test tools/codex-do.test.mjs→pr-land。PR 着地は auto-progress チェック登録済み。
11/29 03:0x 委譲完了（exit 0）: 作業ツリーに codex-do.mjs（buildCheapCodeExecOptions 新設・firstOutputTimeoutSecs 除去＝本体は正しい）と test の差分あり。ただしテストは関数が未 export・未 import で ReferenceError（Windows で 1 fail 実測）。残り: ①codex-do.mjs の `function buildCheapCodeExecOptions` に export ②test の import 一覧に追加 ③test の「Removed buildCheapCodeExecOptions…」コメント行を削除 → node --test tools/codex-do.test.mjs 全件 → commit → pr-land。
11/29 03:2x 無人で再委譲（指示書 Downloads/codex-briefs/cheap-code-first-output-stall-finish.md・3点だけ）→ openrouter-code が900秒無出力で失敗、Codex は cooldown（05:19まで）、変更0件。lanes-disabled は cheap-code:deepseek/glm・deepseek・openrouter-code が 09:39 JST まで停止（誤失敗の連鎖）。→ 05:19 以降に同じ指示書を codex-do で再実行。PR 着地の auto-progress チェック登録済み（期限 11/30 03:27 JST）。夜間バッチは 11/29 03:00 に正常起動を確認（11/28 不実行は一過性）。
11/29 03:13 無人: 残り3点だけの指示書 Downloads/codex-briefs/cheap-code-first-output-stall-finish.md を作り codex-do 実行→変更なし（codex_cooldown 05:19 まで・deepseek 系は6時間冷却＝この不具合で付いた冷却・openrouter-code は no_changes）。冷却を手で外す手段は codex-do に無い。05:19 以降に同じ finish 指示書で codex-do を再実行する。
