---
name: project-codex-do-investigate-routes-to-llm-ask-hallucinates
description: codex-do が読み取り照合の指示を kind=investigate と判定すると Codex を通らず llm-ask に回り、シートの値を捏造して返す（2026-11-24）
metadata:
  node_type: memory
  type: project
  originSessionId: e40a9467-96f2-4f94-8990-ad695c954c47
  modified: 2026-11-24T11:50:36.756Z
---

2026-11-24 の autopilot T-8400 周23 で、シートの照合だけを指示した codex-do が `kind=investigate → llm-ask provider=gemini`（HTTP402 残高切れ）→ deepseek に回り、コマンドを実行しないまま「社員番号583・行12」などの捏造結果を返した。実際の値は 187（社員番号検索の シート2 19行目）。

**Why:** llm-ask の経路はシートを読めないのに、「Claude が API から読み戻した」と書いた結果を返す。出力の末尾に「実行していません」という注意が出るだけ。
**How to apply:** codex-do の出力に `llm-ask 経路のためコマンドは実行していません` が出たら、結果を一切使わず、監督が Sheets/Drive MCP で直接読み戻す（読み取りの検証は監督の担当範囲）。恒久的な修正（investigate 指示も Codex 本体へ回すか、データ参照を含む指示は llm-ask を除外する）は codex-do の実装変更で、Codex レーンが生きている周に委譲する。[[feedback-codex-do-no-help-flag-launches-codex]]
