---
name: feedback-design-defaults-to-claude-doing-work
description: kim 2026-09-06「Claudeを直ぐに使わせようとするからそこを特に気をつけて」— コスト体制の設計監査で最優先に見る欠陥は「Claude が自分で手を動かすのが既定になっている箇所」
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 31c1b58c-e026-48a7-8464-b44df77b6fb1
  modified: 2026-09-06T14:45:49.165Z
---

kim 指示(2026-09-06、コスト削減体制の設計監査の途中): **「Claudeを直ぐに使わせようとするからそこを特に気をつけて」**。

**Why:** 体制の思想は「Claude=監督、実働=他AI」だが、実測すると既定が Claude に倒れている箇所が多数あった:
- 委譲率の分子に Sonnet/Haiku(=Claude)が入り、Claude サブエージェントを使うほど「委譲」に見える(kim機7日: sonnet+haiku 3.69M ≈ codex 3.47M)。真の非Claude委譲率は約27%。
- cheap-code(GLM/DeepSeek で動く `claude -p`)の出力が `default` tier=監督に数えられ、他AIへ流すほど委譲率が**下がる**逆インセンティブ。
- cost-routing-gate が「探索は Agent(Explore)へ」と Claude サブエージェントを推奨。Agent の model 既定は親(Fable/Opus)継承。
- 無人ジョブ(auto-session 03:20 等)が `claude -p --model sonnet` で走る=人が待っていないのに Claude。
- 自律改善ループの auto-codex は Mock PR で実 PR を作らず、共有ツリーで `git reset --hard`/`clean -fd`(他セッションの未コミット変更を破壊)。実質 human 起票のみ=「測って報告するだけ」に戻っていた。

**How to apply:** コスト系の設計・レビューでは、①「Claude→Claude」を委譲と呼んでいないか ②非Claude 経路を使った時に KPI が悪化しないか ③無人・非対話の処理が Claude で動いていないか ④hook/ゲートの推奨先が Claude(Agent/Explore)になっていないか、を最初に点検する。監督自身も探索・レビュー・調査を Agent ではなく `gemini -p` / `codex-do --review` へ出す。関連: [[project-cost-work-loop]] [[feedback-never-trade-dev-quality-for-cost]] [[feedback-proactively-expand-ai-fleet]]
