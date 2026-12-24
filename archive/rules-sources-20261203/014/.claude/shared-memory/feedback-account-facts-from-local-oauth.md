---
count: 2
name: feedback-account-facts-from-local-oauth
description: アカウントのメール/組織/プラン種別/seat tier はローカルの oauth 記録で確認できる（ブラウザ不要）。手渡し前にここを先に埋める
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8760ef05-674e-44ae-8ef3-adb9a9f11369
  modified: 2026-10-10T18:09:20.064Z
---

そのPCの Claude アカウントの素性（メール・組織・プラン種別・seat tier・role）は、外部照会なしでローカルから確認できる。`~/.claude.json` の `oauthAccount`（emailAddress / organizationName / organizationType / subscriptionType / seatTier / organizationRole）と `~/.claude/.credentials.json`（subscriptionType / rateLimitTier / scopes）を読む。

**Why:** 2026-10-11、cr@orgiast.jp が「Fable を監督に使ってよいか」の問いで、前セッションは spend report の CSV ダウンロード（人間のブラウザ操作）を手渡した。しかし cr@ が 管理者@・seisaku-team@ と同一のオージャスト `claude_team` プラン（seatTier `team_tier_1`）であることはローカル記録で判明し、手渡しの範囲を「seat tier が同一かのみ」まで縮小できた。手渡しを出す前にローカルで答えられる部分を埋めていなかったのが原因（[[feedback-finish-self-work-before-handoff]]）。

**How to apply:** 「このアカウントはどのプラン/組織か」を問う手渡しの前に、必ず `~/.claude.json` の oauthAccount と `.credentials.json` を読む。外部状態の否定断定は避け、Admin API 等は実際に叩いて確かめる（例: 通常キーで `/v1/organizations/cost_report` は HTTP 401 "requires an Admin API key" を返す）。関連 [[project-cr-pc-sales-booth-handover]]

## 索引の要約
- プラン/組織/seat tierは ~/.claude.json oauthAccount で外部照会なしに確認
