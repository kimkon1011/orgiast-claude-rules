---
name: reference-claude-academy
description: Claude Academy(academy.claude.com) は Anthropic 公式の無料学習サイト。日本語22コースを一次検証済み。onboarding・研修に使える
metadata: 
  node_type: memory
  type: reference
  originSessionId: a54f319b-a3cc-4338-91d5-a33a2181ba17
  modified: 2026-09-13T16:20:09.420Z
---

# Claude Academy — https://academy.claude.com/

Anthropic 公式・無料・ログイン不要で閲覧可（進捗/バッジは claude.ai アカウント要）。2026-08 下旬公開。
2026-09-14 に一次検証済み（[[P-0016]] 有効性検証・auto-session run 2026-09-14-7）:

- 全30コース/4トラック。**日本語版は22コース**（実物: `assets/v1/content-ja-meta-*.js` に日本語本文メタが実在。
  対応言語 de/es/fr/ja/ko/zh-CN/zh-TW。`data-ip-country` で JP は /ja 自動遷移）
- 日本語ありの主要コース: Claude 101 (2.5h) / **Claude Code 101 (1.5h)** / **実践Claude Code (1h・権限・MCP・フック)** /
  MCP入門+高度 / サブエージェント / エージェントスキル / 中小企業のためのAI Fluency / Claude API (9h)
- 英語のみ: AI-Native SDLC Playbook / Enterprise展開 / Human Agent Teams (Beta) 等
- 出典: https://www.watch.impress.co.jp/docs/news/2134964.html / https://gigazine.net/news/20260821-anthropic-claude-academy/

**Why:** 新規メンバーの Claude onboarding や研修に無料公式教材として使える（当社の skills/hooks/MCP 運用と直接整合）。
**How to apply:** 「Claude の使い方を学びたい」「研修教材」と言われたらまずここを提示。onboarding に組み込む提案は kim 判断待ち。
AI教室料金調査（P-0037）では無料の公式競合ベースラインになる。
