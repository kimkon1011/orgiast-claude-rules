---
name: project_reply_check_learning_loop
description: 返信チェック(kim代理回答)に muse-agent-bridge 式のキュー・送信直前の文脈再取得・kim修正の学習ループを組み込む。2026-11-06 23:30 に Fable5.1 監督で夜間着手予約済み
metadata:
  node_type: memory
  type: project
  originSessionId: 73a1cf46-a214-4a60-8e34-748c9672db27
  modified: 2026-11-06T14:32:48.288Z
---

kim 2026-10-27 依頼（usedhonda/muse-agent-bridge の考え方を「kim の代わりに質問へ回答する仕組み」= reply-check スキルに組み込み、kim の修正をループで反映して精度を上げる）。

- 指示書: `C:/Users/uers/.claude/night-briefs/reply-check-learning-loop-20261106.md`
- 起動: タスク `Orgiast-ReplyCheckLearning-Night-20261106`（2026-11-06 23:30、wscript→node→`claude -p --model claude-fable-5-1`）、ログ `~/.claude/night-briefs/reply-check-learning-20261106/session-output.txt`

- 2026-11-06 23:20 kim 追加依頼「Discord の金功勇宛メッセージは**すべて**代理回答」→ 指示書 §3.E（全件収集・漏れ検査・Bot 代筆定型文・承認後送信）として追記済み。

- 2026-11-06 23:3x kim「Discord 内に限り送信は許可なしで可・見出し【kimのClaudeによる代理回答】必須」→ 指示書 §3.E-5 を自動送信（08:00〜21:00・相手ごと1時間3通・停止スイッチ・判断要は kim-inbox ask・送信後 info）に変更。夜間セッションは 23:31 起動で、変更前の指示書を読んだ可能性がある。**翌朝以降のセッションは、自動送信の定期ジョブが登録され、見出しを付けない本文を送信ツールが拒否することを確認し、未反映なら Codex で反映する。**

**Why:** kim が週次リミット逼迫のため「リセット後の夜間に Fable 5.1 で」と指定。
**How to apply:** 同じ目的を昼のセッションで重ねて着手しない。翌朝はログと kim-inbox の報告で結果を確認する。関連: [[feedback_reply_as_kim_via_bot_ghostwrite]]
