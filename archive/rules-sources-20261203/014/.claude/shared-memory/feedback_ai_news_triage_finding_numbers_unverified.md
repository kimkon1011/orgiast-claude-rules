---
count: 2
name: feedback-ai-news-triage-finding-numbers-unverified
description: "ai-news-proposals.jsonl の triage `finding` に書かれた具体的数値は一次情報で裏が取れないことがある。P-0032 で「Glass≈95,000円/中央値≈80,000円/+15%」が実価格 $1,500・$999 と全く違っていた。実行時は finding を結論の根拠にせず自分で検索し直す"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b0caee2a-a58a-4eea-bf0f-02fc16429930
  modified: 2026-09-14T16:08:59.597Z
---

`~/.claude/ai-news-proposals.jsonl` の `verdict` / `finding` は triage（安価なLLM・openrouter 等）が付けた**推定**であり、具体的な数値が入っていても一次情報に基づかないことがある。

**実例（2026-09-15、P-0032）**: finding は「Glassの価格≈95,000円が市場中央値≈80,000円より約15%高く、平均より高価と結論付けている」だったが、同定した Google Glass の実価格は **Explorer $1,500 / Enterprise Edition 2 $999**（円換算 ¥150,000〜230,000）で、95,000円でも80,000円でも15%差でもない。**結論の方向（高い）だけが偶然一致していた**。

**How to apply:**
- auto-session の「AIニュース提案」消化では、`finding` は**読むだけにして結論の根拠にしない**。必ず WebSearch / 一次ソースで自分で数値を取り直し、レポートには出典URLを付ける。
- triage の数値と自分の実測が食い違ったら、**レポートに「triage の数値は再現できず誤り」と明記する**（黙って差し替えると、後で finding だけ読んだ人が誤った数値を再利用する）。
- 提案文の「市場平均と比較して」等は比較対象が定義されていないことが多い。「いつの・何と比べた倍率か」を自分で明示して書く。
- 提案の元発言に製品リンクが無い場合、**同定（referent resolution）自体が結論を左右する**ので、同定根拠と同定リスクをレポートに書く。→ [[feedback-negative-claim-primary-source]] [[project_ai_news_triage]]
