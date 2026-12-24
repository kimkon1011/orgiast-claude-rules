---
status: PROMOTE
count: 3
name: feedback-cheap-ai-small-tasks-not-codex
description: 実装を Codex に偏らせない。deepseek(qwen 直起動)に「2ファイル・100行以内・既存を消さない」の小分け指示で渡すと通る。大きい指示は既存テストを壊す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 96005bd5-2760-4c0f-af4e-dc8164a92c60
  modified: 2026-11-11T03:52:01.653Z
---

管理者 2026-11-11「Codex に頼る割合が多すぎる。他の AI に振り分けて」。

- 実測（作業用011・直近7日の実装依頼）: Codex 成功221回／枠切れで起動できない試行3,913回。代替AIは持ち時間 deepseek 400秒・gemini 200秒に削られ必ず時間切れ→Codex しか残らなかった（PR #1883 で implement は最低1200秒・上限900秒枠内に）。
- 大きな指示書を deepseek に丸投げ → codex-do.mjs を +507/-212 で書き換え、既存テスト22件を壊した（採用せず）。
- 同じ deepseek に「1件だけ・2ファイル・100行以内・既存を消さない・テスト結果を貼る・commit しない」で渡す → 37行・229 pass で一発合格（約20分）。
- qwen CLI は未導入だと deepseek/openrouter-free レーンが候補外になる（npm i -g @qwen-code/qwen-code、0.27.2）。直起動: OPENAI_API_KEY=***REDACTED*** OPENAI_BASE_URL=https://openrouter.ai/api/v1 で `qwen --auth-type openai -m deepseek/deepseek-v4-flash -y --max-wall-time 1400 -p "Follow-the-instructions-provided-on-stdin." < 指示.md`（worktree を cwd に）。
- openrouter-free（cohere/north-mini-code:free）は「完了」と答えて変更0件を2回。結果は必ず git diff と Windows の node --test で読み戻す。

**Why:** Codex の枠は全セッション共有で、戻るたびに使い切られる。待つと1件の修正が30時間以上止まった。
**How to apply:** 実装はまず小分けにして deepseek(qwen) へ。Codex は大規模変更か、安いAIが2回続けて失敗した時だけ。関連 [[feedback-progress-report-without-asking]]

## 索引の要約
- 11/11 管理者 指示・2ファイル100行で一発合格
