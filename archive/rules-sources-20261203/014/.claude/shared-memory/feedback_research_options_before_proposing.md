---
name: feedback_research_options_before_proposing
description: 費用・プラン・契約・招待・アカウント作成・手作業を伴う提案は、user に聞かれる前に比較表(2案以上×月額×得られる枠/効果×手間)+出典+推奨を作ってから出す。stop-gate の decision-research-gate が機械で差し戻す（kim 2026-10-10 厳命・全PC全アカウント）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e1819d47-1188-491a-bdde-afed981f901f
  modified: 2026-10-11T12:44:00.835Z
---

判断を user に求める提案（有料化・プラン変更・メンバー招待・購入・契約・アカウント作成・手作業）は、**user に「検証してる？」と聞かれる前に**、Claude が選択肢を洗い出して比較してから出す。

**Why:** 2026-10-10、Codex の上限対策で「ChatGPT Business にメンバー招待」を比較なしで勧め、kim に「チームプランになるのでは」「個別とどちらがコスパ高いか検証してる？」と指摘されて初めて調べた（結果: Business は Plus と同じ枠で月払い $25 と割高、共有アカウントの Pro 5x が手間ゼロで同単価）。kim「指摘がなくても先回りして調べる結論にならないか。いろんなケースでこれが多すぎる。全PC全アカウント全 Claude Code で絶対に起こらないように」。

**How to apply:**
- 比較表は「現状維持・無料の代替を含む2案以上」×「月額」×「得られる枠・効果」×「user の手間（回数）」。出典は ~/.claude/pricing-brief.md、無ければ WebSearch の一次情報。推奨案と理由を必ず書く。
- 機械化: orgiast-claude-rules `tools/decision-research-gate.mjs`（stop-gate-runner 内）。比較表・費用・効果・出典・推奨が欠けると [RESEARCH-FIRST] で差し戻す。比較不要なときだけ `[RESEARCH-OK] <理由>`。
- ONBOARDING §1.1 の 🔴 行に正本（圧縮版 CLAUDE.md に自動で入り全PCへ配布）。

- **支払い元を先に特定する（2026-10-11 追記）**: 課金・解約・プラン変更を kim に頼む前に、kim@ の Gmail をレシート検索（`from:***REDACTED***@google.com` / App Store / Stripe 等）して「どのストアのどのアカウントで課金しているか」を確定してから手順を書く。実例: seisaku-team@ の ChatGPT Plus が Google Play（支払い元 kim@ の Google アカウント）で、Web の解約・変更が効かず kim が画面を往復した。

関連: [[feedback_handoff_one_shot_all_cases]] [[feedback_minimize_user_work_absolute]] [[feedback_cost_effectiveness_first]]
