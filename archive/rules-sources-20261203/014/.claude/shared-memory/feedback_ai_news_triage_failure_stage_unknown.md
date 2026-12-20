---
count: 2
name: feedback-ai-news-triage-failure-stage-unknown
description: 夜間バッチ ai-news-triage の「判定失敗N件」は検索失敗とLLM失敗を区別していなかった。段階別に永続化しないと真因が永久に分からない（2026-09-13 実測でLLM側のJSON非返却が主因と判明）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c2ec9a7c-9afc-4b13-a922-890e058daf58
  modified: 2026-09-12T19:13:41.755Z
---

夜間バッチ `ai-news-triage` の status `ok:検証N件 … 判定失敗N件` は、**検索(web-search)の失敗と LLM 判定の失敗を同じカウンタに混ぜていた**。失敗は `warn:` 行としてログに流れるだけで永続化されないため、翌晩には「どの段階で・何が」失敗したか復元できない。そのせいで 09-11〜09-12 の 2 晩、「真因は検索レーン枯渇」という**誤った結論**が next-session.md に書かれ、`--provider` を deepseek に変える（＝無関係な）対処が繰り返された。

**How to apply:**
- 失敗を計上する処理を書くときは、**必ず「どの段階で落ちたか」をタグ付けして永続化する**（今回: `~/.claude/ai-news-triage-failures.jsonl` に `{t,id,stage:'search'|'llm',message}`）。ログ行だけにしない。
- status 文字列は既存の抽出正規表現（`tools/nightly-batch.ps1` の `^(ok:検証…)`）と既存テストが依存している。**形式を変えず、段階別の内訳は一致しない別行の診断行として出す**のが安全（ps1 は `Select-Object -Last 1` で最後の一致行を取るので、非一致行は無害）。
- 長時間ジョブには**実行時間の上限**を入れる。`ai-news-triage --limit 60` は上限が無く、09-13 03:18 開始の実プロセスが 45 分滞留した（通常 7 分）。上限超過分は**状態を書き換えず pending のまま次回へ**回す。
- 実測 2026-09-13: 真因は検索ではなく **LLM 側の `判定JSONを復旧できません`**（フォールバック先が `responseFormat: json_object` を守っていない疑い）。

関連: [[feedback-verifier-blind-to-whole-category-deletion]] [[feedback-execute-verify-before-done]] [[feedback-fallback-executor-report-is-unverified]]
