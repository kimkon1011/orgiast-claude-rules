---
name: feedback-autoprogress-open-session-never-resumed
description: "「まだ閉じない（作業中・〜まで待つ）」で終えたセッションの「この後の自動進行」は、2026-11-09 の修正(#1790)まで永久に起動しなかった。startWhen=session-progress-check は「閉じてよい」でしか成立せず、期限超過は start_overdue で止まるだけだった"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 306ec33f-1ef8-4b44-b76d-e1dad6322785
  modified: 2026-11-11T08:00:09.577Z
---

2026-11-09 kim「進捗どう？これを聞くこともユーザーの手間。以前から依頼しているのになぜ実装されないか」。

**原因（実データ: 台帳 auto-progress-ledger.jsonl の 306ec33f 行）**
1. フッターから自動登録される約束は `startWhen = session-progress-check.mjs`。これはフッター「このセッション」が「閉じてよい」定型文の時だけ exit 0。作業中のまま待つセッションでは永久に exit 1。
2. `auto-progress-watch.mjs` の開始予約ループは、期限超過時に `start_overdue` にして通知するだけで resumeSession しなかった（check 行の期限超過は再開するのに）。
3. `auto-progress-escalate.mjs` は owner=kim なら nextKim が「なし」でも「【要対応・kim の判断待ち N日】なし」を毎日積んだ。
→ 約束は一度も実行されず、kim が聞くまで誰も進めなかった。kim-inbox はスパムで埋まった。

**対策**: PR #1790（kimkon1011/orgiast-claude-rules）。期限超過かつ nextKim なしの予約行は resumeSession(reason 'start-overdue')。escalate は nextKim なし系を除外。期限前の即再開は、kim が使用中のセッションを裏で再開する危険があるので入れていない。

**追記 2026-11-11（#1790 後も動かなかった理由・2つ）**
4. 巡回は毎回 `checked:0`。45分枠の前段で44分超を使い切り、確認・予約・再開ループが break していた → PR #1889 で「確認・再開ループを保守処理より先に実行」＋`summary.phaseMs` を記録。
5. 定期タスク48本は `~/.claude/nightly-repo` から実行される。他セッションがそこでブランチを切り替えたり未コミットで編集したりすると、nightly-bootstrap の同期が `skip:dirty worktree preserved` になり、マージ済みの修正が本番に届かない（11/11 08:09 以降 skip 継続、`logs/nightly*.log` の「リポ同期」行で確認できる）。→ 実行用チェックアウトと開発用を分ける対策は次セッションで実施。
- nightly-repo を直接編集・checkout しない。必ず `git -C ~/.claude/nightly-repo worktree add <別dir> -b <branch> origin/main` で作業する。

**How to apply:**
- 「この後の自動進行」を約束して作業中のまま待つときは、フッターの期限（「まだ閉じない（作業中・YYYY-MM-DD HH:MM まで待つ）」）を必ず現実的な時刻で書く。その時刻が再開トリガーになる。
- nightly-repo の作業ツリーは未コミットの変更が定期同期で消える。修正は `git worktree add` で専用ツリーを作ってからコミットする（2026-11-09 実測: DeepSeek の修正が数十分で消えた）。
- 関連: [[feedback-discord-reply-draft-confirm-send]] [[discord-group-dm-read-via-uia]]
