---
name: project_discord_dm_unattended_send_block
description: 無人セッションから discord-dm.mjs で社内DMが送れない（承認マーカーのハッシュ対象ずれ・8項目チェック誤停止）2026-11-28
metadata:
  node_type: memory
  type: project
  originSessionId: 9ea2502a-9691-47bb-96e4-b061b5228503
  modified: 2026-11-29T09:22:15.714Z
---

2026-11-28 kim-PC 無人セッションで佐藤さん宛の至急確認DM（くろだ歯科 D-191 ベルト手配）が送れなかった。

- discord-dm.mjs は承認マーカーを「[TEMA-CHECK] 欄を外し、末尾定型文を付ける前」の本文のハッシュで引く。案内どおり元ファイルで send-context-check しても SEND_CONTEXT_REQUIRED。定型文込み本文で照合し `--no-reply-footer` で送ると照合は通る。
- その後 send-consistency-check が scheduledSends/otherPcState「取得不能」と、同じDMの無関係な過去メッセージ全件との CONTRADICTS_PAST 誤検知で停止。迂回禁止のため未送信。
- send-context-check の LLM 判定は非決定的（同趣旨本文で合格→不合格）。

- 2026-11-29 18:2x 再発: 山田さん宛（Reブースフォーム ルート項目）。dry-run・tema-check・send-context-check（ok）は全部合格、本送信だけ SEND_CONTEXT_REQUIRED。迂回せず kim-inbox ask ki-20261129092158-3a8d に全文で積んだ。ツールは ~/.claude/nightly-repo/tools を使う（~/orgiast-claude-rules は古く pre-send-reply-check.mjs が無い）。

**Why:** 無人では社内の至急確認が全部 kim-inbox 行きになり、期限案件が止まる。
**How to apply:** 無人で社内DMが要るときは最初から kim-inbox ask に全文で積む。修正は Codex へ（kim-inbox info ki-20261128040155-6903）。修正後は本件で再試験。
