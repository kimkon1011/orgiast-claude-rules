---
name: feedback-declared-autoprogress-must-run-in-same-turn
description: 「この後の自動進行」に書いた作業は同じターンで着手（Agent/Codex/cron 登録）するか台帳に載せる。宣言だけして止まり、4日後に kim から「進捗どうかな」と聞かれた（2026-10-14 R640 移行）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5beac1a2-8b8d-4730-8b91-a5aea4c5a359
  modified: 2026-10-23T09:53:17.378Z
  count: 2
---

2026-10-10〜14 の R640 サーバー移行セッションで、応答末尾に「この後の自動進行: fleet-mail で SSD を集める／Linux 構築計画を作る／落札できなかった分は予備で差し替える」と 3 回書いたが、どれも**着手せずに応答を終えた**。kim は 10-14 に「進捗どうかな？こういうことを毎回聞かなくて良いように」と指摘。メモリ入札も上限額が相場の 1/3 で全敗していたが、誰も気づかなかった。

**Why:** 「この後の自動進行」は次ターン以降の自分への約束だが、セッションが止まれば誰も実行しない。Stop hook の next-action-gate は「3 行が書かれているか」しか見ず、履行は追っていなかった。

**How to apply:**
- 「この後の自動進行」に書く作業は、**同じ応答の中で** Agent（background）・codex-do・cron/タスク登録・auto-session の台帳登録のどれかに載せてから止まる。載せられないなら「次に kim がすること」でも「自動進行」でもなく「未着手（理由）」と書く。
- 宣言は `~/.claude/auto-progress-ledger.jsonl` に Stop hook で自動記録され、`auto-progress-watch.mjs` が 1 日 2 回（09:00/18:00）停滞を判定して自動再開＋共有 Sheet、kim-PC が 08:40 に DM でまとめる（orgiast-claude-rules feat/auto-progress-watch、2026-10-15 実装）。
- 自動入札の上限額は、登録前に同型番の**落札相場（終値）**を frima-search / scout で取り、相場の 1.0〜1.2 倍で設定する。現在価格を基準にしない（[[reference-frima-prize-used-search]]）。
- **3回目（2026-10-23 返信チェックのセッション）**: kim から「進捗どう？聞くのも手間。前から頼んでいるのに、なぜ実装されないのか」と指摘された。
  - 台帳には status=open で記録され、watch も毎時 result=0 で動いていた。
  - 真因1: watch の再開は別プロセスの `claude --resume` で行われ、結果は Sheet と朝8:40の DM にしか出ない。**kim が見ている開いたチャットには何も返らない**。
  - 真因2: 開いているセッションは、バックグラウンドの通知が尽きると誰にも起こされない。
  - 真因3: 前回の対策は「宣言を台帳へ」の1経路だけだった。「同じセッション内で定期的に自分を起こす」経路は作っていなかった。
- **対策（必須）**: 「この後の自動進行」が残ったままターンを終えるときは、**CronCreate で session 内の定期チェック（毎時。:00 と :30 は避ける）を登録してから止める**。
  - プロンプトには未完了項目の一覧、変化があった時だけ報告すること、全部終わったら CronDelete することを書く。
  - ジョブは7日で消え、セッションを閉じても消える。セッションをまたぐ分は、これまでどおり台帳と watch が拾う。
- 関連: [[feedback-handoff-regret-root-cause-every-time]] [[feedback-always-close-with-next-and-autopilot]]
