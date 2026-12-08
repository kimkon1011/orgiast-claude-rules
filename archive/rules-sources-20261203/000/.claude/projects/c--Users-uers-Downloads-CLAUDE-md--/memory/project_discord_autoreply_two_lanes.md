---
name: project-discord-autoreply-two-lanes
description: Discord kim宛自動代理回答は2系統（サーバー内メンション=discord-autoreply.mjs／個人DM・グループDM=discord-beeper-autoreply.mjs）。止まった時の確認順
metadata:
  node_type: memory
  type: project
  originSessionId: 664afc56-0d44-4556-801b-c6fb380bdf5f
  modified: 2026-11-13T10:03:27.765Z
---

Discord の kim 宛自動代理回答は2系統（2026-11-13 PR #1992 で統合・再開）。
- サーバー内で kim をメンションした投稿: `tools/discord-autoreply.mjs`（タスク OrgiastDiscordAutoReply・5分ごと）。Bot API の guild search なので**個人DMは原理的に見えない**。
- 個人DM・グループDM: `tools/discord-beeper-autoreply.mjs`（タスク OrgiastDiscordBeeperAutoReply）。Beeper Desktop API 経由、kim-PC 専用。Beeper が落ちていると止まる。
- 旧 `discord-dm-drafts.mjs` は下書きのみ（Beeper 有効時は SKIP）。
- 見出し【kimのClaudeによる代理回答】、送信記録 `~/.claude/discord-autoreply/sent-log.jsonl`（`discord-autoreply.mjs sent --since 24h`）、判断待ちは kim-inbox ask・送信は info（kim 宛 Discord DM は使わない＝組織指示16）。

**Why:** 2026-11-13 「自動回答動いていない」の原因は、①サーバー側が 11/12 に別セッションの `pause`（PAUSE ファイル "manual"）で止まったまま ②個人DM担当が下書き専用＋PowerShell ETIMEDOUT ③DM対応PR #1935 が競合で未着地、の3つが別セッションに散っていたこと。
**追記 2026-11-13（セッション 59d8d868、PR #1996/#1997）:** kim 方針は「転送せず全部その場で暫定回答し、後で kim が直す」。返信対象は既定24時間（`DEFAULT_MAX_REPLY_AGE`）、一括の取りこぼし回収は `once --max-age-hours 48`（1〜168）を `limited` が消えるまで繰り返す。期限切れは skipped を保存しない。`uncertain`（読み戻し失敗）は次に自分の送信があれば自動で解除される。既知の弱点＝複数質問を1通の「保留」でまとめて返す・「未確認です／kim が後で確定」が多い。
**How to apply:** 「自動回答が来ない」と言われたら、まず `~/.claude/discord-autoreply/PAUSE` の有無と中身、`~/.claude/logs/discord-autoreply.log` 末尾の `paused`、該当メッセージがDMかサーバーかを確認し、DMなら Beeper 側タスクとログを見る。[[feedback_claim_the_objective_before_working]]
