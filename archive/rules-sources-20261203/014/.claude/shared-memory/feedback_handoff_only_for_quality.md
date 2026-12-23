---
name: feedback-handoff-only-for-quality
description: user に手作業を頼めるのは「人がやると品質が上がる」時だけ。効率理由と経路探索の打ち切りは違反。ONBOARDING §1.1.1
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b5eebc8b-3391-4466-bf26-ca0a2e4a9cb9
  modified: 2026-08-30T00:00:14.176Z
---

kim 指示 (2026-08-28):「完結できることをユーザーの手間を掛けさせないで、それでクオリティが変わるならユーザーの手間を介入させて良い。ただし Claude code が効率化というだけの理由でユーザーの手間を掛けさせないこと。」

正本は ONBOARDING §1.1.1（全PCへ配布済み・PR #109）。

**許される（品質理由）**: 経営判断・意思決定（受注ステータス、単価据え置き可否）／Claude が持たない暗黙知・好み／法的責任を伴う承認・顧客提出物の最終確認／初回 OAuth 同意・APIキー発行・アカウント作成・物理操作。

**禁止（効率理由）**: 実装が面倒・コード量が多い／**自動化経路の探索を打ち切った**／トークン・時間の節約／「最後の1ステップだけ」。

**Why:** 手渡しを「一律悪」として扱っていた旧ルールでは、分類する動機がないため抜け穴を通る方向に圧力がかかった。実際 2026-08-28 に、同じPCに SA+DWD で完結できる経路があったのに GAS 経由の5ステップ手順を kim に提示し、旧 gate の「(自動化|MCP|CLI).*(試し|不可)」で素通しした。

**How to apply:** 手渡す時は `[手渡し判定]`（品質理由／試した自動化経路を具体名で3つ以上・結果付き／未試行で却下した経路と理由）を書く。これが唯一の通過条件で、`~/.claude/rule-enforcement.json` が block のときは経路4件・却下2件に上がる。「自動化を試したが不可でした」だけの一文は通過理由にならない。廃止された無検査タグ（HANDOFF-OK）は使わない。関連: [[feedback_max_automation_minimum_handoff]] [[feedback_never_handoff_doable_work]] [[project_rule_compliance_loop]]

## 索引の要約
- 効率理由・経路探索の打ち切りは違反。ONBOARDING §1.1.1
