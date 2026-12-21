---
name: project_kim_inbox_bulk_triage_20261121
description: 2026-11-21 kim-inbox 一括仕分け（ask 1430→129）の方法・取り消しログ・残った構造問題
metadata:
  node_type: memory
  type: project
  originSessionId: 454fc287-2239-442c-bf58-cb0293bd8f75
  modified: 2026-11-21T08:19:00.408Z
---

2026-11-21 に kim-inbox を一括仕分けした。ask 1430→129、info 5715→718（48時間超の自動報告は seen）。

- 方法: `--dedupe-existing --apply`（407件 merged）→ 規則ベースで期限切れ・重複・自動通知を drop / seen → 残り588件を llm-ask（openrouter）で A/B/C/D に分類 → 監督が抜き取りで確認 → 話題ごとにまとめ、期限切れを drop。drop と seen は状態を変えるだけで、ファイルは残る。
- 取り消しログ: `~/.claude/kim-inbox-triage-20261121.jsonl`（5423件）と `~/.claude/kim-inbox-triage-20261121-stage2.jsonl`（483件）。
- 一覧: スプレッドシート「kim-inbox 仕分け結果 2026-11-21」（ID 1A-awmUI5zcI847_VczKazfTGzPYCdZVNR6N17QJYomI、kim@ のマイドライブ「kim-inbox 仕分け記録」フォルダ）。
- 落とし穴: 1件ずつ lock を取るため、5千件の dropItem に20分以上かかる。安いAIに話題をまとめさせると、存在しないIDを返すことがあった（61件）。照合して捨てること。

**Why:** 積み上がりの原因は2つ。auto-progress-escalate が同じ質問を毎日言い換えて積むこと、レーン停止通知が ask として積まれること。終了したセッションの「A/B/C で返して」型は、文脈がないので kim は答えられない。
**How to apply:** 再び溜まったら同じ手順で処理する。恒久策（レーン通知を info にする・エスカレーションを5日で自動取り下げ）は next-session の【夜間】1c に積んである。[[feedback_minimize_user_work_absolute]]
