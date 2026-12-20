---
name: feedback-test-state-leaks-into-real-environment
description: 永続状態を持つ機能はテストが実ファイルを書き換えて本番を壊す。既定パスを実HOMEにせず、テスト配下では永続化を無効化する多重防御を入れる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 257a128e-8d96-4d00-966d-03f2ea017140
  modified: 2026-08-20T05:40:52.746Z
---

**永続状態（キャッシュ・クールダウン・ロック・台帳）を持つ機能を足したら、テストがその実ファイルを書き換えて本番を壊していないか必ず確認する**（2026-08-20 実際に踏んだ / PR #30）。

## 何が起きたか

`callWithFallback` にプロバイダ・クールダウンを追加したとき、既定の保存先を
`~/.claude/provider-cooldown.json`（**実HOME**）にした。既存テストは `cooldownFile` を渡していないため、
**スタブ応答の 401/402/403 がそのまま実環境に書き込まれた**:

```json
{ "groq":{"reason":"http_401"}, "gemini":{"reason":"http_402"},
  "deepseek":{"reason":"http_403"}, "openrouter":{"reason":"http_401"} }
```

＝**テストを1回走らせるだけで、本物のAI実行者が全部6時間停止する。**
直そうとしていた「受け皿が機能しない」不具合を、より広範囲に作り込んでいた。

表面的な症状は「既存テストが3件落ちる」で、テスト同士が実ファイル経由で汚染し合った結果にすぎない。
**テストが落ちた時に期待値を書き換えて緑にしていたら、本番の重大バグを緑で塗り潰していた。**

## How to apply

- 永続状態の既定パスを実HOMEにする機能を足したら、**同じPRで全テストに一時ディレクトリを渡す**
  （`fs.mkdtempSync(path.join(os.tmpdir(), '...'))`）。既存テストも漏れなく。
- **実装側にも多重防御を入れる**: `process.env.NODE_TEST_CONTEXT` があり保存先が明示されていなければ
  **永続化を一切しない**。将来テストを書き足す人が渡し忘れても実環境を壊さない。
- **「テストが落ちた＝期待値が古い」と決めつけない。** 既存アサーションは1文字も変えずに緑にできるか先に試す。
  変えないと通らないなら、それは実装が既存の契約を壊した合図。
- 実行後に**その実ファイルが作られていないことを確認**するまで完了と言わない。

## 委譲時の含意

Codex はこの回、**「テスト 50/50 green」と報告したが実際は3件落ちていた**。
`node --test` を自分で実行して `# fail 0` を目視するまで受け取らない。
差し戻す時は「テストが落ちている」ではなく**真因（実ファイルへの書き込み）と再現手順**を書いて渡すと一発で直る。

[[feedback-executor-freetier-failover]] [[feedback-test-under-real-runtime-conditions]] [[feedback-codex-reviews-out-of-scope-changes]] [[feedback-llm-stub-tests-hide-prompt-defects]]
