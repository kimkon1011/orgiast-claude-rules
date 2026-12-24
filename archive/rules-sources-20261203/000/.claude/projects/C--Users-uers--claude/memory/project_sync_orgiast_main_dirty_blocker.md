---
name: project-sync-orgiast-main-dirty-blocker
description: 夜間ジョブ sync-orgiast-main が毎時 DIRTY_WORKTREE_SKIP で停止中の正体（orgiast-main の未コミット131パス）と ENAMETOOLONG 既修復の確認結果
metadata:
  node_type: memory
  type: project
  originSessionId: d72e7efd-e106-4e29-bdcf-d2c4a65eae87
  modified: 2026-10-17T04:07:39.725Z
---

2026-10-17 調査完了: `logs/sync-orgiast-main.log` の毎時エラーの正体は、`C:\Users\uers\orgiast-main` の worktree が **未コミット131パス（modified 90 / untracked 41）** で汚れているための `DIRTY_WORKTREE_SKIP`。中身は実差分（行末ノイズではない）: ONBOARDING.md +33、tools/fleet-mail.mjs +45 ほか tools 一帯と `.expense-leak-evidence/` 一式（expense-leak-check レーンの成果物）。

- **データ喪失は無い**: rescue 機構がローカル rescue ブランチに snapshot 済み（`rescue/sync-orgiast-main-20261017-090503` 0373e2b / `rescue/sync-orgiast-main-20261017-090508` ebf7226）。
- **ENAMETOOLONG は既修復**: `nightly-repo/tools/rescue-policy.mjs` の %(tree) 一括解決化で対策済み。ログ上も 2026-10-16T20:05 以降再発なし（08:05/15:05 のみ）。
- **残る blocker は worktree 汚れだけ**: rescue は snapshot 専用で clean はしない。GitHub 同期は dirty が解消されるまで停止し続ける。

**Why:** 未コミット差分が他レーンの成果物なので、夜間ジョブ側から勝手に commit/discard できない。所属レーン（fleet-mail 系・expense-leak-check 系）が正規 PR 化するまで同期停止が続く構造。

**How to apply:** この dirty 131パスを片付ける時は、rescue ブランチ ebf7226 の内容と突き合わせて「どのレーンの成果か」を特定してからそのレーンで PR 化する（auto-session や夜間ジョブからの直接 commit は禁止）。同期再開は commit 後 次の毎時実行で自動的に回復する。

## レーン分解（2026-10-17 実測・ファイル名クラスタベースの暫定。PR化前に各レーンで内容突合が必要）

1. **gate ロールアウト系（最大・modified 90件の大半）**: `*-gate.mjs` / `*.gate.test.mjs` 一式（stop-gate, next-action-gate, handoff-*-gate, lane-abandonment-gate, url-account-gate ほか）+ `register-hooks.mjs` + `setup-manifest.json` の modified、新規 `gate-runtime.mjs` / `gate-contracts.mjs` / `gate-hook-runner.mjs` / `japanese-reply-gate.mjs` / `gate-rollout-manifest.json` / `gate-remedies.md`、作業dir `.gate-rollout-check/`。`japanese-reply-gate.mjs` は**現役の stop hook 本体**（未コミットのまま稼働中＝worktree を clean すると hook が壊れる危険あり、PR化の順序に注意）。
2. **fleet-mail 機能追加系**: `fleet-mail.mjs`（判断依頼 `[判断依頼]` 検出・remoteName 解決・resolveFleetLabel 追加）/ `pending-decisions.mjs` / `fleet-inbox-context.mjs` の modified+新規、作業dir `.fleet-mail-work/`、`decision-watch.mjs` / `register-decision-watch.*`。
3. **expense-leak-check 系**: `.expense-leak-evidence/`（bundle/patch/検証JSON）+ `.expense-leak-work/` + `expense-leak-check.test.mjs` の modified。 HEAD 直近の b759ba7 と同テーマ（コミット漏れの検証資産か後続差分）。
4. **lane-doctor 系**: `.lane-doctor-implementation/` / `.lane-doctor-src/` / `.lane-doctor-work/`。
5. **雑・小物**: `discord-autoreply.mjs` + `register-discord-autoreply.ps1`、`model-scout.mjs`(+test)、`install-keyserve-enroll.ps1` + `keyserve-distribution-manifest.json`、`.stall-sweeper/`、`.wt/`、`docs/incidents/`、`nightly-rescue-cleanup-preview.txt`、ONBOARDING.md / INSTALL.md / rules-extracted の doc 系 modified。
