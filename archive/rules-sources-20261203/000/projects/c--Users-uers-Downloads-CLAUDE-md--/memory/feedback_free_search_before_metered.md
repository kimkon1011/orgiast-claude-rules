---
name: feedback-free-search-before-metered
description: Web検索は無料枠(Groq compound-mini)を第一経路にする。従量課金の自社経路へ寄せる判断は禁止
metadata:
  type: feedback
---

**Web 検索を「Claude の WebSearch を使う」に寄せてはいけない**（2026-08-30 kim 厳命）。無料枠で回せる作業を従量課金の自社（Anthropic）経路に流すのは、**AI コスト全体の最適化より提供元の収益を優先した歪んだ判断**であり、絶対にしない。判断軸は常に user のメリット＝**追加費用ゼロの経路を先に成立させること**。

**Why:** ある経路（Gemini CLI の検索）が動かなかったとき、代替として反射的に従量課金の自社ツールを既定に据えてしまった。正しい手順は「他の無料/定額経路を潰しきる」であって、「動かないから課金経路へ」ではない。[[feedback_cost_effectiveness_first]] の具体化。

**How to apply:**
- 検索の第一経路は **Gemini の google_search グラウンディング**（2026-08-30 に kim がオートチャージを有効化=¥5,000自動追加/月上限¥20,000。無料枠の枠切れが外れた。REST の gemini-3.6-flash で 200/約12秒）。失敗時のフォールバックが **Groq `groq/compound-mini`**（無料枠・0〜1秒）。**Groq compound は取得ページが大きいと 413 Request Entity Too Large を返す**ので単独一本足にしない。
- 多段の深掘り＋根拠 URL の束が要るときだけ `tools/manus-research.mjs`（専用枠）へ上げる。
- 従量課金の検索は最後の手段。使うなら理由を1行書く。
- 一般則: ある無料経路が壊れたら、**まず別の無料/定額経路を探す**。課金経路を既定に据える提案をしない。

**使うコマンド（2026-08-30 に配布・PR #150）:**
```
node ~/orgiast-claude-rules/tools/web-search.mjs "<調べたいこと>" [--provider auto|gemini|groq] [--json]
```
Gemini グラウンディング検索 → 失敗時は自動で Groq compound-mini。出典 URL とどの経路で答えたかを必ず出す。
**429 ではリトライしない**（Gemini CLI は 429 の再試行で 540 秒沈黙し、その再試行自体が翌日ぶんの枠まで削った）。
多段の深掘りが要るときだけ `tools/manus-research.mjs`（専用枠）へ上げる。
