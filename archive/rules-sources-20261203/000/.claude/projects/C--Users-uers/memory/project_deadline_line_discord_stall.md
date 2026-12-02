---
name: project_deadline_line_discord_stall
description: deadline-watch の LINE/Discord watermark 停止は 11/29 に原因確定（Discord=新着なし正常、OpenChat=意図的停止）。1sCzmIvF だけ未確認
metadata:
  node_type: memory
  type: project
  modified: 2026-11-29T12:23:34.524Z
  originSessionId: 85072bb2-f0f0-4da9-87a5-5afb6798423c
---

2026-11-29 21時 無人調査で確定（kim-inbox info ki-20261129122315-baf9）:
- Discord（watermark 11/04）: 正常。朝バッチ intake は毎日実行（discord-inbox-state lastIntakeAt 更新）、`discord-inbox-intake.mjs --dry-run` で API 応答・新着0。受信箱チャンネル 1508437329247862794 への人の投稿が 11/04 以降ないだけ。
- LINE 1RRBNc_2…（watermark 11/04）: `line-history-sync.mjs --dry-run` で pending 0＝シートとローカル一致。取得元 ~/.claude/line-openchat/2026-11.jsonl が 11/04 00:17 で停止。原因はタスク ClaudeMobile-LineDesktopExport の無効化（11/11 09:31 別セッションが「kim の PC 使用中に LINE を乗っ取る」ため意図的に停止）。中身は AI 系オープンチャットで顧客 LINE ではない。
- LINE 1sCzmIvF…（watermark 11/09）: 未確認。この席は Drive コネクタ無し・Write でのスクリプト作成は委譲ゲートで止まる。読むなら codex-do 指示書か Drive コネクタのある席で。

**Why:** 再調査の重複を防ぐ。顧客期限の漏れ懸念は 1sCzmIvF の出どころ次第。
**How to apply:** 再調査しない。残りは 1sCzmIvF の最終行確認だけ（Codex 回復 12/2 05:27 以降）。OpenChat 取込再開は「PC 使用中に画面を奪わない」方式ができてから。
