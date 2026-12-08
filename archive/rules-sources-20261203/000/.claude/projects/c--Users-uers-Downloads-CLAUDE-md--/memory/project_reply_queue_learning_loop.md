---
name: project_reply_queue_learning_loop
description: 返信代行（reply-check）に muse-agent-bridge 型のキュー・送信直前 receipt・kim 修正の学習ループを組み込み、Discord の kim 宛は全件を承認なしで代理回答する（2026-11-07 夜間に Fable 監督・Codex 実装で着手）
metadata:
  node_type: memory
  type: project
  originSessionId: 7d1b049d-bd84-45e0-9bdf-2f132b1066a5
  modified: 2026-11-07T20:52:00.000Z
---

# 返信代行のキュー化・学習ループ・Discord 全件代理回答（2026-11-07 着手、同日完了）

- 依頼: kim 2026-10-27「usedhonda/muse-agent-bridge の考え方を kim 代理回答の仕組みに組み込み、kim の修正をループで反映」。2026-11-06 23:20 追加「Discord の金功勇宛は全件代理回答」「Discord 内に限り kim の許可なしで送信可。見出し【kimのClaudeによる代理回答】必須」。
- 指示書: `~/.claude/night-briefs/reply-check-learning-loop-20261106.md`。Codex 指示書: `~/.claude/night-briefs/codex-reply-queue-AB-20261107.md`（キュー＋学習）、`codex-reply-discord-E-20261107.md`（Discord 全件・スキル改訂・夜間ジョブ）。
- 全段階完了: PR #1663（A+B+D: キュー・学習ループ・夜間ジョブ登録・スキル改訂）2026-11-07 マージ。PR #1685（段階E: Discord 全件代理回答）2026-11-07 21:19 マージ。PR #1686（SKILL.md 注意書き更新）2026-11-07 作成済み。
- 2026-11-07 の実測: Codex は 03:27→08:35→13:39 と上限が延び、codex-do の内蔵フォールバック（deepseek / gemini-cli の agentic CLI）は 500 秒・250 秒で時間切れ（変更ゼロ）。API 直叩きの llm-ask（gemini / deepseek）は数秒〜数分で応答し、生成→監督レビュー→`claude -p`（Sonnet、lane-guard の委譲扱い）でテスト実行、という経路が実用的だった。
- 構成: `tools/reply-queue.mjs`（正本 `~/.claude/reply-queue/queue.json`、key=channel:thread:message、queued→drafted→presented→approved|edited|rejected|no-reply→sent|failed|uncertain、receipt 60 秒・新着で queued に戻す、uncertain は自動再送しない）／`tools/reply-learning.mjs`（`~/.claude/reply-learning/corrections.jsonl`、`kim-voice.md`、gmail-sync・promote・metrics・nightly）／`tools/discord-autoreply.mjs` 改修（5 種収集→enqueue→自動送信 08:00〜21:00 JST、同一相手 3 通/時、停止スイッチ `~/.claude/reply-queue/discord-autosend.disabled`）／定期 `OrgiastReplyLearningNightly` 04:40。
- 既存の `OrgiastDiscordAutoReply`（5 分ごと）が旧見出し【Claude自動返信】でメンションのみ返していた。改修後は同タスクが新ロジックで動く（nightly-repo が main 同期後）。
- 精度ログ: Google スプレッドシート「返信代行_精度ログ」（kim@orgiast.jp の Drive、id は `~/.claude/reply-learning/sheet-id.txt`）。
- 制約: メール・LINE・Messenger は従来どおり承認後のみ送信（組織指示 11）。kim 個人 DM で Bot 不参加のものは収集不可（セルフボット禁止）。

関連: [[feedback_reply_as_kim_via_bot_ghostwrite]] [[feedback_nightly_jobs_run_from_a_separate_synced_checkout]]
- 2026-11-12 停滞再開で検証: OrgiastDiscordAutoReply（5分ごと）と OrgiastReplyLearningNightly（04:40）は result=0 で稼働、queue.json は line:sent 1件。ブランチ feat/reply-queue-learning-loop は未着地差分なし（作業ツリー .wt/reply-queue-20261107 は残置・削除は kim 許可後）。この目的は完了、セッション 7d1b049d は閉じた。
