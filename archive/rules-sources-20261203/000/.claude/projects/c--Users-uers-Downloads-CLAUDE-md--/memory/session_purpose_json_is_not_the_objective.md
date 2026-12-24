---
name: session_purpose_json_is_not_the_objective
description: ~/.claude/session-purpose/<id>.json の purpose は「最初の user プロンプト」。目的として使うとノイズ床1.00で常時誤検知になる
metadata:
  type: reference
---

`~/.claude/session-purpose/<sessionId>.json` の `purpose` フィールドは **そのセッションの最初の user プロンプト**を保存している。
中身は `<agent-message from=...>`、`<ide_opened_file>`、フックの注入文、URL 1本、スラッシュコマンドの説明文など。

- 無関係なセッション同士の類似度（ノイズ床）が **1.00** に達する → どのしきい値でも常時誤検知。
- 目的として使えるのは **transcript の assistant 行の `**[本セッションの目的]**` 宣言**（ノイズ床 0.04）。
- transcript を走査する時は `rec.type !== 'assistant'` を必ず捨てる。user 行を拾うと
  「目的を宣言せよ」と指示しているテンプレ文を拾い、全セッションが同じ目的に見える。

**Why:** 2026-09-24、session-claims.mjs の初版がこの purpose を優先して読み、`--list` が通知文と URL だらけになった。
テストは緑だった（合成テストの入力の形が本物と違った）。

**How to apply:** セッションの「目的」を機械的に扱う実装では、必ず transcript の宣言行を正本にする。
新しい判定ロジックを書く前に、無関係なもの同士の類似度（ノイズ床）を先に測る。 [[session_claims_ledger_filters_candidates]]
