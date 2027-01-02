---
name: feedback-single-night-sample-is-not-evidence
description: "夜間バッチの改善は1晩の数字で「改善した」と結論しない。夜窓(00:30 JST=前日15:30Z)で分割して2晩以上、かつ時刻帯分解して発生源を特定してから言う。2026-09-29 実測: rate-budget の 429 は「8.8%改善」→翌晩20.3%で反証、真の発生源は夜間バッチではなく朝6時台の並列バーストだった"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 13da2e48-fbc0-46c9-b96f-1baf02d08699
  modified: 2026-09-28T18:14:08.800Z
---

# 1晩の数字で夜間バッチの改善を断定しない（2026-09-29 実測で反証済み）

**事象**: LLM レート制御 PR #571 のマージ後、最初の1晩（09-27 JST 夜）の groq 429 が 8.8% と出たため「44.3% → 8.8% に改善」と結論した。翌晩（09-28 JST 夜）は **20.3%** に戻っていた。`~/.claude/executor-usage.jsonl` を夜窓（00:30 JST = 前日 15:30Z 開始）で分割して再集計して発覚。

**Why:**
- 夜間バッチの1晩は n=80〜160 程度。1晩の率は日次タスク構成で簡単に倍半分動く。単晩サンプルでの before/after 断定は、次セッションが誤った前提（「もう直っている」）で動く原因になる＝既存の失敗パターンの再発。
- さらに **時刻帯分解をしないと発生源を誤る**。今回 after の groq 429 は 21:00-22:00Z（06:00-07:00 JST の朝バースト）に 18/22 件集中で、夜間バッチ窓ではほぼ 0 件だった。「夜間バッチの429率」として語っていた数字は、実は別のワークロードのものだった。

**How to apply:**
1. 夜間バッチの改善判定は **2晩以上**、かつ窓を明示（00:30 JST = 前日 15:30Z）して夜ごとに出す。スクラッチ: `~/.claude/scratchpad/rate429-by-night.mjs`。
2. 率を出す前に必ず **時刻帯（UTC hour）分解**して、発生が特定の時間帯に偏っていないか見る。偏っていれば「夜間バッチの数字」として扱わない。`rate429-deep.mjs`。
3. 分母（http= 実リクエスト数）を必ず併記する。率だけの before/after 比較は n の差で嘘をつく。
4. 対象 provider だけでなく全 provider 合計も同時に出す（1社を落とすと他社へ逃げて率が下がる「見かけの改善」を検出するため）。

関連: [[feedback-execute-verify-before-done]] [[feedback-prove-necessity-before-asking-user]] [[feedback-absence-in-claude-logs-is-not-absence]]
