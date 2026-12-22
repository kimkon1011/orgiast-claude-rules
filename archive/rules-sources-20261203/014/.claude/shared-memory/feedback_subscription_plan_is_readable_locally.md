---
name: feedback_subscription_plan_is_readable_locally
description: 契約プラン(Claude Code / Codex)は kim に聞かなくてもローカルの設定ファイルから読める。~/.claude.json の oauthAccount と ~/.codex/auth.json の id_token クレーム
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 8e6bab30-f582-4b61-b135-aadaa03be70d
  modified: 2026-09-05T12:11:52.896Z
---

**「今どのプランを契約していますか」を kim に聞いてはいけない。ローカルに書いてある。**

2026-09-05、私はシート月額を kim に手順つきで聞こうとしたが、kim から
「**そちらで見に行けないの？**」と指摘された。実際、両方ともローカルから読めた。

## Claude Code のプラン

`~/.claude.json` の `oauthAccount`:

```
oauthAccount.seatTier                  = team_tier_1        ← Team プラン
oauthAccount.userRateLimitTier         = default_claude_max_5x  ← Max 5x 相当の枠
oauthAccount.organizationRole          = primary_owner
oauthAccount.subscriptionCreatedAt     = 2026-04-20T02:54:44Z
oauthAccount.accountUuid               = ...
```

読み方: `seatTier` がプラン種別、`userRateLimitTier` が実際の枠の大きさ。
公表価格（claude.com/pricing・2026-09 実測）は Team standard $20/月(年払い)・$25/月(月払い)、
**Team premium $100/月(年払い)・$125/月(月払い)**。どちらのシートも Claude Code を含む。

組織のユーザー数は Admin API で取れる（`~/.claude/cost-monitor.env` の `ANTHROPIC_ADMIN_KEY`）:

```
curl -s https://api.anthropic.com/v1/organizations/users?limit=100 \
  -H "x-api-key: $ANTHROPIC_ADMIN_KEY" -H "anthropic-version: 2023-06-01"
curl -s https://api.anthropic.com/v1/organizations/me -H ...   ← 組織名
```

## Codex(ChatGPT) のプラン

`~/.codex/auth.json` の `tokens.id_token` は JWT。**payload を base64url デコードするだけ**で分かる:

```
https://api.openai.com/auth.chatgpt_plan_type              = "plus"
https://api.openai.com/auth.chatgpt_subscription_active_until = ...
email                                                       = seisaku-team@orgiast.jp
```

**トークン本体は絶対に出力しない。クレームだけ抜くこと。**
`active_until` はローカルキャッシュなので**過去日付になっていても失効とは限らない**
（`last_checked` が古いだけのことがある。実際に codex が動いているかで判断する）。

**Why:** プラン情報は「kim にしか分からないこと」ではなく、**このPCに書いてあること**だった。
§1.1 の AUTOMATION-FIRST は「手作業を頼む前に、ローカルの設定・transcript・トークンから復元を試す」
と定めていて、今回はその1段目を飛ばして手順書を書いてしまった。

**How to apply:**
- 契約・アカウント・ID の類を聞きたくなったら、まず `~/.claude.json` / `~/.codex/auth.json` /
  `~/.claude/*.env` / 各CLIの設定ディレクトリを見る。**聞くのは最後**
- 公表価格は一次ソースを取りに行く（claude.com/pricing は WebFetch で取れる。
  **openai.com の価格ページは JS 描画＋ヘッドレス遮断で取れない** — 生HTMLに残る断片で拾うか、未確認と書く）
- 未確認の数字は「たぶん $20」と埋めない。**取れなかったと書く**

関連: [[feedback_max_automation_minimum_handoff]] [[feedback_credentials_never_reask_universal]]
[[feedback_nontechnical_full_procedure]] [[feedback_cost_effectiveness_first]]
