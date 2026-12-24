---
name: project_presend_reply_check_pr2964
description: "送信前の相手発言照合（11/28 東邦ハイツ控え再発防止）PR #2964 は 11/28 15:07 マージ済み。全PC反映が残り"
metadata:
  node_type: memory
  type: project
  originSessionId: 2e5359c4-0a4c-47f0-8290-119028b384e8
  modified: 2026-11-28T06:12:03.796Z
---

PR #2964（kimkon1011/orgiast-claude-rules）は 2026-11-28 15:07 JST にマージされた（b6c387a9）。pre-send-reply-check・sendMessage の合格マーカー・oneoff-send-gate が入った。報告は gb-reports\saihatsu-full-1128-hikae\REPORT.md と Google Doc「再発防止フル報告_東邦ハイツ控え_20261128」。

**Why:** CLAUDE.md.template は render-claude-template（ONBOARDING.md＋tools/claude-md-preferences.md）の出力と一致しないと CI の rule-dedupe が落ちる。さらに配布用の上限が 28,922 bytes なので、全文ブロックは入らず参照1行だけにした。全文は claude-md-block.mjs で各PCの CLAUDE.md に差し込むが、テンプレートから作り直されると消える。

**How to apply:** 残りは全PCへの反映（011・008・014・018 は着手可。999 は送信系・プリンター禁止。004・015・019 は 12/1 18:10 以降）。テンプレートへ追記するときは preferences か ONBOARDING を直して render し、手で編集しない。
