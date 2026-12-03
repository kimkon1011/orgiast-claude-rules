---
name: project_trial_channel_autoreply_move_to_018
description: トライアル生チャンネルの「（オージャスト 自動応答）」Botを作業用018へ移す件。引継書Docあり・018送付済み(2026-11-07)
metadata:
  node_type: memory
  type: project
  originSessionId: c7bf901e-9674-4f36-b55f-01c94d9242b6
  modified: 2026-11-07T05:30:00.000Z
---

Discord「オージャスト「社員＋tr＆int」」(ch 1382597125757735023)で clawd-connector が「（オージャスト 自動応答）」付きでトライアル生に返信している。2026-11-03 22:08 JST 開始・毎時8分ごろ。kim が 2026-11-05 に「作業用018(w018-PC・cr@)へ移したい」と依頼。

- 引継書 Google Doc: 1IbMgmLQmmmkzMuBt_eGO2DoRozIxpZYlw0SZTkN6kNE（kim@所有、cr@orgiast.jp 編集共有済み）。新系統は tools/trial-channel-autoreply.mjs＋タスク OrgiastTrialAutoReply、二重返信防止で旧系統と並走可。
- **018送付済み**（2026-11-07）。fleet-mail ID: mail-1794028230282-451947aa（w018-PC へ note 送信）。
- **旧系統の所在は未特定**。照会して該当なし: kim の RemoteTrigger 6本、kim-PC Documents\Claude\Scheduled 11本、kim-PC の Claude/Codex 会話記録・nightly-repo・orgiast-claude-rules・auto-session-tree・D:\Claude、gh code search（CJK取りこぼしあり）。
- **他PCへの照会も送信済み**（2026-11-07）:
  - cafe015-PC → mail-1794028296979-ffc66e79（prompt）
  - nishi-PC → mail-1794028309963-0de3db7c（prompt）
  - kimko-PC → mail-1794028389350-03a8a82d（prompt）
  - 未照会: cr@orgiast.jp / seisaku-team@orgiast.jp / nishi@orgiast.jp の claude.ai Routines（上記PC経由で間接照会済み。各PCの返信待ち）
- 自己紹介への返信に、シート「トライアルの方にやっていただきたい業務」(1Kdyr8Mih2ihFmxM46Cg22RpRCVdM9qIFhVNpBY4EG_c) の一文＋URLを必ず入れる（kim 2026-11-04）。

**Why:** 旧系統が見つからないまま新系統を作ると二重返信になる。
**How to apply:** この件を再開したら、まず他PCからの返信（fleet-mail replies）を確認し、旧系統を特定できたら停止してから切り替える。関連 [[project_discord_autoreply_bot]] [[project-trial-participation-reply-no-chase]]
