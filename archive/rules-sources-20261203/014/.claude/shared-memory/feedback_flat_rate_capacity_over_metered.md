---
name: feedback-flat-rate-capacity-over-metered
description: 定額AIプランは「同梱枠が額面を超えるか」と「無人パイプラインから叩ける互換エンドポイントがあるか」の2条件で判定する。定額レーンの容量不足が委譲率低下の主因になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 48e21f25-20bd-44ca-b915-b5d72d4cc6a6
  modified: 2026-08-20T04:51:40.147Z
---

定額プランの採否は次の2条件で機械的に判定する。①**同梱枠が額面を超えるか**（超えない=ただの従量）②**OpenAI/Anthropic 互換エンドポイントがあり無人CLIパイプラインから叩けるか**（IDE専用UIは我々の自動化から呼べない=対象外）。

実測（2026-08-20）:
- **GitHub Copilot** は 2026-06-01 に Premium Request → **AI Credits(1cr=$0.01)** へ移行。Pro $10→1,500cr($15)/Pro+ $39→7,000cr($70)/Max $100→20,000cr($200)/**Business $19/席→1,900cr($19)=アービトラージ0**。無制限なのは inline補完・next-edit のみ＝エージェント用途では使わない部分。**削減目的では不採用**。
- **Microsoft 365 Copilot** は chat-completions API を持たず、プログラム経路は Copilot Studio / Azure PAYG メーター＝従量。**「定額で組み込む」が原理的に不成立**。加えてオージャストは Google Workspace 側なのでスタック二重買いになる。
- 逆に**採用条件を満たす**のは Cerebras Code($50/月・OpenAI互換・GLM-4.7・24M tok/日)、Z.ai GLM Coding Plan(Anthropic互換)、MiniMax Coding Plan、Codex(ChatGPT定額)、Claude Code(シート定額)、Gemini CLI(AI Pro)。
- **Manus/Kimi 会員は買わない判断**。Manus はクレジット制で深い調査1回≈900-1,000cr＝Pro $20で月4タスク＝量産エンリッチに向かない（無料枠300cr/日で据置、量産は grounded Gemini/Groq へ）。Kimi は前払い従量$20で直近7日2回しか使っておらず定額会員($19〜)の意味がない。

**真因はベンダー選定ではなく容量**: 委譲率11%・Opus 90%の主因は「規律違反」ではなく、実装の定額レーン=**Codex が ChatGPT Plus $20 の1アカウント(seisaku-team)を全12PCで共有**していたこと（`~/.codex/auth.json` の id_token の `chatgpt_plan_type` で確認できる）。従量側は kim-PC 単独で月$5,300規模。**定額レーンの容量を買い増さないと委譲は物理的に起きない**。

**How to apply**: 「定額にして削減」の検討時は、まず①②で候補を篩う。次に「今ある定額レーンが枯れていないか」を先に測る（auth.json のプラン種別・キー残高・レート制限の実測）。ベンダーを増やす前に、既にある定額枠の**容量不足**を疑う。[[project-ai-executor-tools]] [[project-cost-work-loop]] [[feedback-cost-effectiveness-first]]
