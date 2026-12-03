---
name: project-deepseek-direct-via-openrouter
description: DeepSeek 直結は残高切れ(402)のまま OpenRouter 経由で運用すると 2026-11-21 に Claude 判断。公式に自動チャージ機能が無いため
metadata:
  node_type: memory
  type: project
  originSessionId: 8844a2fc-19b2-4481-8cb8-9e68bbc1d9ca
  modified: 2026-11-21T11:12:06.936Z
---

2026-11-21 時点で DeepSeek 直結（キー末尾 7db0・契約 seisaku-team@orgiast.jp）は 402 Insufficient Balance。lane-doctor --probe では `deepseek ✅(OpenRouter経由)` で業務は止まっていない。

DeepSeek 公式プラットフォームには自動チャージ機能が無い（手動トップアップのみ。api-docs.deepseek.com/faq ほか）。直結に戻すと残高切れのたびに kim の手動入金が発生するため、**入金せず OpenRouter 経由（オートチャージ済み）で運用する**と Claude が判断した（支払い不要・取り消し可）。

**Why:** user の手作業を最上位コストにする原則。OpenRouter 経由の単価差は小さく、手動入金の繰り返しより安い。
**How to apply:** 「deepseek が billing で停止」の通知・修復TODOが来ても入金依頼を出さない。OpenRouter 経由が生きていれば対応不要。通知が kim-inbox に積まれ続けるなら、OpenRouter 経由で稼働中のレーンの billing 停止を info 扱いにする修正を Codex に出す。関連: [[feedback_lane_disabled_masks_real_cause]] [[project_ai_executor_tools]]

**2026-11-21 恒久策着地（PR #2527）:** `tools/lib/lane-health.mjs` で via 先が生きている非codexレーンと quota_wait/usage_limit/rate_limit を silent にし、fleet-lane-health-report の通知と「通知の原因調査・修復」TODO 起票から外した（集計表には残る。代替先も停止なら従来どおり通知）。それでも deepseek/groq の停止通知が再起票されたら、別経路（lane-doctor 自身・auto-progress-escalate）を疑う。
- 直結の残高照会キーはこのPCでは末尾 658b（`~/.claude/deepseek.env`）。
