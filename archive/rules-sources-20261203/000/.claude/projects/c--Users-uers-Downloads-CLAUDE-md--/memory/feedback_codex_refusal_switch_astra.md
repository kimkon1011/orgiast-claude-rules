---
name: feedback_codex_refusal_switch_astra
description: Codex 通常レーンが「自律的な外部操作の強化」と誤判定して実装を断ったら、背景説明を足して --lane astra で再依頼すると通る。pr-land は WSL では動かない
metadata:
  node_type: memory
  type: feedback
  originSessionId: ad594f57-95a6-4553-8232-d6861a7ea349
  modified: 2026-11-28T01:03:11.322Z
---

codex-do の通常レーンが、push を減らす・時間上限を付けるだけの保守変更を「自律的な外部操作ワークフローの実装・強化」として断ることがある（変更0件・exit 0）。指示書の先頭に「自社ツールの保守・実行量を減らす変更で、新しい外部操作は足さない」と性質を書き、`--lane astra` で再依頼したら実装された（2026-11-28 cost-improve-loop、PR #2953）。

また `tools/pr-land.mjs` は WSL の Codex から実行すると「kim 操作席専用です」で止まる。PR の着地は kim-PC の Windows から監督が実行する。

**Why:** 終了コード0でも変更0件なら失敗。同じ通常レーンへの再投入は時間の無駄。
**How to apply:** codex-do の結果は「変更ファイル N 件」で判定し、0件で拒否文があれば astra へ切替。PR 着地は Windows 側で。
