---
name: feedback-codex-do-deepseek-timeout-env-override
description: codex-do の deepseek 予備レーンは既定 60秒(初回出力)/180秒(implement) で成功作業も打ち切る。env で延長すれば通る
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0eb6e097-81b5-47f5-9d72-157ebf16a2bf
  modified: 2026-11-28T23:18:35.956Z
---

Codex 本体が cooldown 中に codex-do が deepseek 予備レーンへ回ると、既定の「初回出力 60 秒」「implement 180 秒」で打ち切られ exit 75（変更0件）になる。2026-11-28 15:14 に次の env を付けて再実行したら、約4分で成功した（報告書・Drive Doc 更新まで）。

`CODEX_DO_DEEPSEEK_FIRST_OUTPUT_TIMEOUT_SECS=600 CODEX_DO_DEEPSEEK_TIMEOUT_SECS=1500 CODEX_DO_FALLBACK_BACKEND_TIMEOUT_SECS=1500 node tools/codex-do.mjs --prompt-file … --timeout 1800`

**Why:** 既定値は tools/codex-do.mjs:1418（60秒）と :705（180秒）。コメント上の成功 p95 は 524 秒で、既定では成功作業まで切ってしまう。
**How to apply:** cooldown 中に予備レーンへ委譲するときは最初からこの env を付ける。ただし 1500 秒は長すぎて、成果なしでも 1500 秒走り切る（2026-11-28 実測 1058/1500/1511 秒）。小さな修正なら 540 秒（FIRST_OUTPUT 300）で足りた（2026-11-29、2ファイルの修正とテストを約3分でコミット）。指示書は対象の関数・行・実例まで絞るほど通る（広い調査指示は「的外れの差分」で終わった）。既定値そのものの修正は残TODO（[[feedback-codex-do-bg-timeout-kills]]）。
