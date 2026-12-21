---
name: feedback-local-llm-hardware-roi
description: ローカルLLM用GPU機の購入は現状ペイしない。判定の3条件と損益分岐の計算根拠
metadata:
  node_type: memory
  type: feedback
  modified: 2026-08-23
---

# ローカルLLM機の購入は現状ペイしない（2026-08-23 判定）

kim から「このPCを買ってローカルLLMを組んだ方がコスパ良くなる？」と聞かれた時の確定回答は
**No（見送り）**。同じ質問が再発したら再調査せずこの判定を出す。

**Why:**
- **Claude Code 本体は定額シート課金**なので、ローカルLLMを入れても**1円も減らない**。
  減らせるのは従量課金の「安いAI実行者」分だけで、実額は**直近7日で $0.23**（月$1〜3相当）。
  19.6万円のPC ÷ 月300円 = **回収54年**。電気代（GPU常時稼働 月2,000〜3,000円）込みで**永久に回収しない**。
- **VRAM が全て**。検討対象だった RTX 5070 **12GB** で実用に載るのは 7B〜14B(Q4) まで＝
  既に使っている Groq(gpt-oss-120b) / DeepSeek / Kimi K3 より**品質が下でしかも桁違いに遅い**
  （Groq 0.6秒級 vs ローカル数tok/s）。32B は低速、70B+ は不可。
  70B級を狙うなら **VRAM 24GB以上**（3090中古/4090/5090・40〜80万）が必要で損益分岐はさらに悪化。

**How to apply:**
ローカルLLM投資が正当化されるのは次の**3条件のどれかが真**の時だけ。2026-08 時点で**3つとも偽**:
1. 機密データを絶対に外に出せない → 偽（既に Claude/Gemini/Groq に業務データを流している）
2. 月$300以上の従量課金がある → 偽（$0.23）
3. オフライン必須 → 偽

代替の推奨順: ①現状維持（Groq/DeepSeek/Kimi/OpenRouter で月$1〜3）
②**委譲率の改善**（直近11%・目標30%）＝ハード購入より効果が桁違いに大きくコストゼロ
③手元で試したいだけなら既に導入済みの `tools/ollama-ask.mjs`（CPU固定・無料）で体感すれば足りる。

## 関連メモリ
- [[feedback_cost_effectiveness_first]] — 追加費用ゼロの経路を先に検討する（この判定の上位原則）
- [[project_cost_work_loop]] — 委譲率と実額の実測ソース
- [[feedback_model_routing_v2_empirical]] / [[feedback_flat_rate_capacity_over_metered]]
- [[project_pc_memory_upgrade]] — 作業PC本体（別マシン）の増設は完了済み
