---
name: feedback-cheap-ai-down-fix-immediately
description: セッションの途中で安いAI（Codex・Gemini・DeepSeek 等）が止まったら、その場で即座に復旧させる。依頼して待つ・Claude で代替して続ける、はしない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1158a746-d2c6-4c21-b0d9-66f37658726c
  modified: 2026-11-05T03:53:50.487Z
---

[REDACTED]

[REDACTED]

**How to apply:**
1. `node tools/lane-doctor.mjs --probe` で原因を特定する。
2. 当ターンのうちに経路を全部試す。
[REDACTED]
   - 鍵の所在の検索（~/.claude.json、会話ログ）。
   - 同アカウントの他PCセッションへの SendMessage、Discord の fleet チャンネル。
3. 人にしかできない操作（AI Studio でのキーのコピー等）は、準備を全部済ませてから1回だけ頼む。保存と検証は Claude が行う。
4. probe で ✅ を確認してから作業に戻る。
5. `lane-repair-log --result unfixable` は「直した」ことにはならない。2026-11-05 に gemini の 402 を unfixable と記録して先へ進み、kim から「なぜ即座に解決せず放置するのか」と指摘された。真因は `http_402` を `\b402\b` が拾わない分類バグで、OpenRouter への代替経路と kim への通知が止まっていた（PR #1565 で修正）。reason が real_fail_rate など未分類のときは、まずエラー本文と分類ロジックを疑って直す。

[REDACTED]

## 索引の要約
- セッション途中でも通常タスクを止めて直す。依頼して待たない
