---
status: PROMOTE
count: 3
name: feedback-ai-spend-watch-paid-amount-all-accounts
description: 管理者 2026-10-17 厳命。AI の従量課金は「使った額(1組織の Admin API)」でなく「払った額(全アカウントの Gmail 領収書)」で毎日見る。Claude Code を従量課金で動かさない・Claude だけで実装しない を hook で破れなくする（解除は user マーカーのみ）
metadata:
  type: feedback
  originSessionId: 154a43b7-cbd4-408e-8e0f-87b0f7d1ee4e
  modified: 2026-10-17T02:16:53.825Z
---

管理者 原文要旨（2026-10-17）: 「あれだけコスト管理をと言ってたのになぜ発見できなかったか。最終的にいくら API が使われているかは freee とかも見れば気づけるはず。同じことが二度と起こらないよう徹底的に調べて絶対に起こらないようにして。全アカウント・全PC・全 Claude Code で実行される汎用ルールにして。絶対に他の安い AI を使う、Claude だけで絶対に行わない、というルールを絶対に破れないようにして」。

**Why:** seisaku-team@ 名義の別 Console 組織で 7/7 から毎日自動チャージ（$4,240 超）が続き、監視 Admin キーは別組織しか見ていなかった（[[project_ai_spend_blindspot_seisaku_console_2026-10]]）。「使った額」の監視はキーを持つ組織の中しか見えないが、「払った額」はカード明細と領収書メールに必ず残る。freee を待つと月単位で遅い。Gmail は即日で、DWD なら全アカウント分を Claude が読める。

**How to apply:**
1. AI 費用の監視・報告は、Admin API/台帳（使った額）と Gmail 領収書台帳（払った額、`tools/ai-receipt-scan.mjs`、`~/.claude/ai-receipts.jsonl`）の**両方**を見る。片方しか見ていない報告を「問題なし」と言わない。新しいベンダー・組織・アカウントの領収書が出たら、それ自体が異常として 管理者 へ DM。
2. Anthropic Console 組織を見つけたら Admin キーを keyserve（`ANTHROPIC_ADMIN_KEY_<LABEL>`）に入れて `cost-report` の合算対象にする。月間上限と上限付き auto-reload を必ず設定する。共有アカウント（seisaku-team@ 等）の Console にカードを登録しない。
3. Claude Code は Team シートでしか動かさない。`api-billing-guard` が API キー／Console ログインを検知したら全ツール deny。復旧は `claude /login` で subscription を選ぶ。
4. 委譲ガード（delegation-warn / bash-delegation / lane-guard / model-agent-guard）はモデルを問わず常時 deny。解除は user がプロンプトに `[CLAUDE-IMPL-OK]`（実装）または `[API-BILLING-OK]`（従量ログイン）と書いた60分・同一セッションだけ。`~/.claude/cost-enforce-override` と Codex クールダウンの自動解除は廃止＝Claude 自身が作れる抜け道を提案しない。
5. 「絶対に破れない」と言うときは、(a) hook（converge で全PC）、(b) 組織指示（claude.ai Team 設定、hook の無いPCにも効く）、(c) 課金側の上限（上限付き auto-reload・spend limit、未登録PCにも効く）の3層をそろえる。1層だけで「絶対」と言わない。

関連: [[feedback_no_fable5_subagent]] [[feedback_other_ai_is_default_never_offer_removal]] [[feedback_autocharge_on_claude_monitors]] [[feedback_cost_monitor_overstates_use_console_billing]] [[feedback_zero_cost_may_mean_unmeasured]]
