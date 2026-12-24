---
status: PROMOTE
count: 4
name: feedback-explicit-close-vs-clear-instruction
description: セッション終了の提案は「次に user が打つコマンドと順番」を明示する。「/session-close を提案します」だけでは Close か Clear か user に伝わらない（nishi 2026-09-25）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: bcd9cf8c-54f3-482b-92fe-22de7cbdefd4
  modified: 2026-09-25T11:25:32.301Z
---

2026-09-25、目的完了後に「/session-close で区切ることを提案します」とだけ書いたら、user から「このあとの出順がわからない。Close か Clear か」「今後は明確にするようにして」と指摘された。

**Why:** user には /session-close と /clear の違いも、タブを閉じる操作が必要なことも見えていない。提案文が抽象的だと user が止まる（[[feedback-one-shot-user-instructions]] の「往復ゼロ」に反する）。

**How to apply:** セッションを区切る提案は、必ず次の3行の形で書く。
1. このタブで `/session-close` を送る（これがこのタブへの最後の送信）
2. このタブを VSCode の ✕ で閉じる（/clear は使わない。追加送信もしない。理由: プロセスが jsonl を書き戻す [[feedback-close-session-then-keep-talking-recreates-jsonl]]）
3. 新しいタブで `/session-start`

「提案します」で終えず、「次の送信は `/session-close` で大丈夫です」のように user が打つ文字列を1つに絞って示す。

## 索引の要約
- 「/session-close を提案」だけでは Close か Clear か伝わらない。user が打つ文字列を1つに絞る
