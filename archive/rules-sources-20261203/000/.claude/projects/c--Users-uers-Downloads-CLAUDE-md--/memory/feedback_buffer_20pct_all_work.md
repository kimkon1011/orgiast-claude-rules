---
name: feedback-buffer-20pct-all-work
description: 締切・数量は全業務で20%以上のバッファを組む（締切は前倒し、数量×1.2）。相手にはバッファ込みの値だけを伝える。ONBOARDING §2.13
metadata:
  node_type: memory
  type: feedback
  originSessionId: edb4d88d-c037-41c4-81e0-321624c111b9
  modified: 2026-10-27T09:20:08.543Z
---

本当の締切・本当に必要な数量に対して、依頼・発注・手配・スケジュールはすべて20%以上のバッファを組む（kim 2026-10-27・全PC全アカウント・全業務）。正本は ONBOARDING §2.13（PR #1200）。

**Why:** 何かあったときにリカバリし、認識違いがあれば修正してもらう時間を残すため。GridBeyond のパース依頼で、先方への提出日 11/10 をそのまま外注の最終締切に置いたところ、kim から「4日前で依頼して」と直された。

**How to apply:** 依頼文・見積・スケジュールを作るときは、Claude が「本当の締切／バッファ込みの締切」を自分で計算して入れる。外注には本当の締切を書かず、バッファ込みの締切だけを伝える。バッファを入れた日が相手の休日に当たる場合は、さらに前の稼働日にする（例：[[reference-perse-designer-yamada-saori]] は週末に稼働しない）。
