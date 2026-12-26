---
name: project_next_actions_p1_stale_digest
description: 推奨に台帳完了済みP1（T-10977等）が出る原因＝next-actions(03:1x)が前日06:30のタスク要約を読む。修正は Codex 待ち
metadata:
  node_type: memory
  type: project
  originSessionId: 008fcfb4-8438-4671-921f-68d0c24308d8
  modified: 2026-11-30T22:49:50.454Z
---

2026-11-30 03:2x 無人で原因を確定した。`tools/next-actions.mjs` は P1 を `logs/discord-task-digest.log` の最後の JSON の top から取る。OrgiastDiscordTaskDigest は毎日 06:30 実行、next-actions は 03:1x 実行。そのため、日中に台帳で完了になった P1 が翌朝の推奨に出る。
修正方針（P1 を台帳の今の状態で確かめ直す）は指示書 `Downloads/codex-briefs/next-actions-p1-stale-ledger.md` にまとめた。作業ツリーは `C:\Users\uers\.work-na-p1-ledger`（ブランチ fix/next-actions-p1-live-ledger）。
11/30 03:2x の委譲は全レーン失敗（deepseek・openrouter は冷却中、glm は180秒で打ち切り、codex は 06:14 まで待ち）。06:20 以降に自動で再委譲するよう auto-progress に登録済み。

12/01 07:1x 無人で再委譲。codex は冷却中で、openrouter-code（qwen）が180秒で打ち切られ、途中差分（2ファイル）が未コミットで残った。Windows テストは 65/67 合格、2件不合格（excludedLines の宣言順・失敗時に P1 が落ちる）。仕上げ指示書は codex-briefs/next-actions-p1-stale-ledger-v2.md。08:25 JST 以降の自動再委譲を auto-progress に登録済み。
**Why:** 無人セッションが完了済みの P1 を毎回拾って、調べ直しをして空振りする（11/29 と 11/30 に発生）。
**How to apply:** 推奨の P1 を見たら、着手する前に台帳の状態を確かめる。PR ができたら、マージは kim の承認を受けてから行う。関連: [[project_t10977_tottori_prehospital_submission]] [[project_next_actions_suppress_pr2996]]
