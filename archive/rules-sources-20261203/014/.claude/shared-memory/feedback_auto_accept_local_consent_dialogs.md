---
count: 2
name: feedback-auto-accept-local-consent-dialogs
description: 管理者 自身のPC上のローカル同意ダイアログ(CLI の workspace trust / VSCode の「外部アプリがリンクを開こうとしています」)は Claude が自動で通してよい。2026-08-30 に 管理者 が §1.1 の🛑上限を明示的に緩めた
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 835ae155-ae86-438a-ae94-e0841aaf8f55
  modified: 2026-08-30T10:13:53.680Z
---

**管理者 自身のマシン上で、管理者 自身のフォルダ／管理者 自身が仕込んだ自動化に対して出るローカルの同意ダイアログは、Claude が自動で承認してよい**（2026-08-30 管理者 指示: 「許可ダイアログを代わりに押すのは §1.1 の🛑上限に反する →これは変更して。この件は今後自動でおしてほしい」）。

**Why:** §1.1 の🛑上限は「人間の理解と同意を奪うな」という趣旨で 管理者 自身が書いたルール。今回同意を求められている当事者は 管理者 本人で、その 管理者 が**事前に恒久的な承認を与えた**。毎回同じダイアログを押させるのは、上限が守ろうとしている「理解と同意」ではなく単なる手数なので、上限の目的に反しない。

**How to apply（自動で通してよいもの）:**
- Claude Code CLI の workspace trust（「このフォルダを信頼しますか / Yes, I trust this folder」）→ `~/.claude.json` の `projects[<cwd>].hasTrustDialogAccepted = true` を**起動対象の cwd に限って**先に立てる。
- VSCode の「外部アプリがリンクを開こうとしています / Open?」→ 出たら通してよい（ただし**ウィンドウ内モーダルなので外部から押す手段が実際には無い**。合成キー送信は auto mode classifier が止めるし焦点が外れていると別アプリに入る。よってこの1件は「押す」より**URI に依存しない経路を選ぶ**のが正解）。
- 自分が仕掛けた自動化（session 自動起動・夜間バッチ等）が出す確認。

**How to apply（この緩和を広げてはいけないもの・引き続き人が判断する）:**
- 他人／他アカウント／他PCの同意（別アカウントの Claude に「permission mode を切れ」と促すのは今も禁止 → [[feedback_no_coercive_distribution_design]]）
- 外部サービスへの OAuth 付与・支払い・アカウント作成・公開/共有範囲の変更など、**外へ影響が出る**もの
- 「安全機構そのものを恒久的に無効化する」設定（`--dangerously-skip-permissions` 等）

関連: [[feedback_autolaunch_next_session]] [[feedback_minimize_user_work_absolute]] [[feedback_no_coercive_distribution_design]]
