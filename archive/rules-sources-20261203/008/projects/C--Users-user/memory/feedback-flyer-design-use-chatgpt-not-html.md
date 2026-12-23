---
name: feedback-flyer-design-use-chatgpt-not-html
description: チラシ等の見た目勝負の制作物は HTML/CSS 組版の自作案を出さず、ChatGPT 画像モデル（gpt-5.4-image-2）で作る。「AIっぽさを消す」は品質を落とさずに禁止要素を指定することで対応（kim 2026-11-05）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e50bea8a-a15b-4433-97da-17f90a185578
  modified: 2026-11-05T08:05:46.377Z
---

チラシ・告知画像の「デザイン案」は ChatGPT の画像モデル（OpenRouter POST /api/v1/images、openai/gpt-5.4-image-2、input_references）で作る。Claude/Codex が HTML/CSS で組んだ案は品質不足で「全然だめ」と差し戻された。

**Why:** 2026-11-05 260430EIG で「AIで作った感じをなくして」と言われ、AI画像を捨てて HTML 組版の3案（タイポ／マルシェ／ポップ）を出したところ、kim から「全然だめ。ChatGPTでつくって。AIっぽさをできるだけなくすが、デザインのクオリティは落とさない」と指摘された。「AIっぽさを消す」を「AIを使わない」と取り違え、品質を落とした。

**How to apply:** 「AIっぽさを消して」は、ChatGPT の画像生成のまま、禁止要素（光る回路・ホログラム・ロボット・ネオン・つるつるの人物・過剰HDR）と、狙う質感（雑誌写真・リソグラフ・手描きイラスト）を依頼文に書いて対応する。文字は全文を一字一句渡し、生成後に拡大して照合する。Chat Completions 経路は画像を返さないことがあるので画像専用 API を使う。関連: [[feedback-revise-from-latest-existing-version]]

## 索引の要約
- HTML 組版の自作案は「全然だめ」。AIっぽさは禁止要素の指定で消す（2026-11-05）
