---
name: feedback-notebooklm-not-an-executor
description: NotebookLM(2026-07にGemini Notebookへ改称)はコスト削減の実行者(AI艦隊)に入れない — 公開APIが無くパイプで戻せないため。長文脈はGemini APIへ流す
metadata:
  type: feedback
---

NotebookLM / Gemini Notebook は **AI実行者艦隊(llm-ask.mjs / eval-providers.json)には入れない**。2026-08-28 に「コスト削減AIとして漏れているのでは」と確認して調査した結論。

**Why:**
- **公開コンシューマAPIが存在しない**（2026-08 時点。Enterprise 版のみ preview API、旧 Podcast API は deprecated で新規 allowlist 停止）。艦隊の全実行者は「APIキー＋HTTPエンドポイント」で呼べることが前提なので、構造的に登録できない。
- 仮に非公式ラッパ(notebooklm-py 等のブラウザ自動化)を入れても、**Googleアカウント凍結リスク**（[[feedback_retry_thresholds_are_rate_dependent]] / 高頻度Drive APIでの凍結実例）を無人ループに持ち込むだけで、削減額に見合わない。
- そもそも Claude Code のコストは**入力文脈が91%**（[[feedback_cost_is_input_context_not_output]]）。NotebookLM は人が UI で読む RAG ツールで、出力を自動で戻せない＝Claude の作業を代替できない。
- NotebookLM が強い「長文脈の要約・出典付き回答」は、**同じ基盤モデルの Gemini API(無料枠1M)**に既にルーティング済み。API 経路がある方を使うのが正。

**How to apply:**
- 「NotebookLM をコスト削減に使え」と言われたら、艦隊追加ではなく **Gemini(長文脈) へのルーティング**で答える。
- NotebookLM の正しい居場所は**ソース側**: Drive `社内マニュアル_NotebookLM連携`(13分割 Docs) が Growi 取り込みの一次ソース（[[feedback_growi_export_rule]]）。ここは既に稼働中で「漏れ」ではない。
- 公開 API が出たら再評価（Google 公式は「コンシューマAPI開発中」と表明済み）。
