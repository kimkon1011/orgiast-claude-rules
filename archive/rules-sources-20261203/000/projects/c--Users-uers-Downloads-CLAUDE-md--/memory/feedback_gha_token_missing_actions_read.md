---
[REDACTED]
[REDACTED]
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a95a044e-38ea-4fae-92a8-d471c878cb49
  modified: 2026-08-10T18:39:44.284Z
---

[REDACTED]

**Why:** orgiast-weekly-bot で実際に **週次戦略のDiscord配信が3週連続停止**（2026-07-27 / 08-03 / 08-10、schedule 実行18本すべて failure）。真因は preflight job（＝同日重複実行のスキップ判定で `gh run list` を呼ぶ）の 403 で、`needs: preflight` の本体 job が一切走らなかった。修正 = PR #3 で permissions 追加。

**発覚が遅れた構造（要注意パターン）:** preflight は `if [ "$event_name" != "schedule" ]` で即 exit 0 するため、**`workflow_dispatch` の手動実行だけは成功し続けた**。「手で叩けば動く」ので壊れていないように見える。→ cron系の健全性は**手動実行の成否ではなく `--event=schedule` の直近成功日時**で見る。

**How to apply:**
- `gh run list --repo <r> --workflow <w>.yml --event=schedule --limit 15 --json createdAt,conclusion` で cron の生存確認。
[REDACTED]
- artifact を他システムが読む設計なら `retention-days` 失効も同時に効く。[[project-secretary-pc]] の週次分析ウィジェットは weekly-bot の artifact `result.json` を `gh run download` するため、配信停止＋30日失効の二重で 502 になった（`no valid artifacts found to download`）。
- [[feedback-vercel-hobby-cron-unreliable]] と同様、cron は「動いている前提」を置かず定期に実測する。
