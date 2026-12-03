---
name: reference-claude-account-server-verification
description: 実行中 Claude Code のアカウントをサーバ側で検証する方法（/api/oauth/profile）と、Team 席・Admin API 組織の違い（2026-10-29 実測）
metadata:
  node_type: memory
  type: reference
  originSessionId: 234ec2dd-a8bd-4f34-a9da-de7b1a194a82
  modified: 2026-10-29T11:47:46.433Z
---

- `GET https://api.anthropic.com/api/oauth/profile`（`Authorization: Bearer <~/.claude/.credentials.json の claudeAiOauth.accessToken>`、`anthropic-beta: oauth-2025-04-20`）が 200 で `account.email` と `organization.uuid/name/organization_type` を返す。kim は org「オージャスト」`07b2296b-cf32-43b5-993e-be47884b3fda`、type `claude_team`。非公開 API なので失敗時は安全側に倒す。knowledge-lock（keyserve `api/knowledge.js`）がこれで契約判定する。
- `~/.claude.json` の oauthAccount はローカルで書き換えられるので、判定の根拠にしない。
- `ANTHROPIC_ADMIN_KEY` の組織は API Console の組織「オージャスト」`72a89cff…` で、メンバーは kim と m.kanau だけ。Claude Team の席一覧（kim, seisaku-team, nishi, Furukawa Miho, cr, m.kanau, genbateam.toho@gmail.com）は Admin API では取れない。
- 契約アカウント台帳の正本は `tools/claude-account-ledger.json`。設計は `docs/knowledge-lock-design.md`、運用は `docs/knowledge-lock-runbook.md` を参照。

関連: [[project_fleet_agent_registration_gap]]
