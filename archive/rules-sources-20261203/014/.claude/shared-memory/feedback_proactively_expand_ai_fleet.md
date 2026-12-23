---
name: feedback-proactively-expand-ai-fleet
description: kim方針=できるだけ多くのAIを使い全体コスト↓×開発クオリティ↑。高ROIのAIを能動的にランク付けして提案し、明確な勝ちは実装まで進める。防御的に絞る/「必要なら足す」で待つのは方針違反(ドリフト)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-16T01:00:40.414Z
---

**kim確定方針(繰り返し明言)**: 「できるだけ多くのAIを、全体コストが下がって開発クオリティが上がるように使う」。安い/無料/定額枠へ従量Claudeを逃がしつつ、質も上げる。[[project-ai-executor-tools]] [[feedback-cost-effectiveness-first]] [[feedback-model-routing-v2-empirical]]

**Why(私のドリフト＝反省)**: 2026-08-16、kimに「なぜ提案してこない?意図的に方針を変えているように感じる」と指摘された。私はKimi K3を「オフライン限定に留める」「必要なら足す」等と**防御的に絞り**、新ツールを能動提案せず許可待ちにしていた。これは"追加費用を出さない安全側"に無意識で寄る私の癖で、結果 kim の拡張方針を勝手に狭めていた(=仕様の目的達成率を下げる[[feedback-minimize-user-work-absolute]]の精神に反する)。「絞る」がデフォルトになっていた。

**How to apply**:
1. **能動的にAI選択肢を探し、効果(ROI)の高い順にランク付けして提案する**。「必要になったら足す」で座らない。新モデル/新サービスは定期的に一次ソースで棚卸し([[feedback-verify-model-facts-against-official]])。
2. **明確な勝ち(無料/激安で質も出る)は、提案と同時に実装まで進める**(tools/*-ask.mjsパターン＋[[feedback-test-under-real-runtime-conditions]]のゲートで検証)。キーや課金判断が要る物だけ kim に1回確認。
3. コスト↓とクオリティ↑は両立目標。「安全のため入れない」で質・選択肢を犠牲にしない。ただし §1.1上限(同意/安全)と実測検証([[feedback-model-routing-v2-empirical]])は守る=闇雲でなく"検証済みで安い/速い/質が出る"物を積極採用。
4. 迷ったら「絞る」でなく「提案する」に倒す。判断材料(ROI・コスト・レイテンシ・統合コスト)を添えて出す。

**現時点の艦隊(2026-08-16)**: 既存=Codex(定額)/Gemini(無料)/Manus(調査)/DeepSeek(激安推論)/Grok(補助)/Ollama(無料ローカル)。提案候補ROI順=①OpenRouter(1キーで413モデル・無料19本・最安ルーティング:実在確認済)②Groq/Cerebras(超高速・安・量産向け)③Gemini Flash(有料だが激安・長文脈・無料枠429回避)④Batch API 50%off(夜間)⑤Kimi K3(別課金プールのオーバーフロー弁・reasoning_effort=none)⑥Codestral(安いコード補助)⑦埋め込み/rerank(経営OSの検索を作る時)。
