---
name: feedback_org_instructions_3000_char_cap
description: "claude.ai の組織指示は3,000字上限。追記案を渡す前に「現行全文＋追記」の字数を実測し、超えるなら全文の短縮版を渡す"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 53629936-5e34-4492-a598-67d4865c323b
  modified: 2026-11-06T10:30:00.237Z
  count: 2
---

claude.ai の 設定→組織→「組織の指示」は **3,000字上限**（画面右下に `n/3000`）。超えた分は貼れず、末尾が途中で切れる。

2026-11-06 実害: 組織指示 1〜17（約2,900字）に追記案 18〜20 を「末尾に貼って」と渡し、kim がスマホから貼ったら 3000/3000 で 20 番が「別々に改」で切れた（[[feedback_no_fable5_subagent]] に 3,000字上限の記録が既にあったのに確認しなかった）。

**Why:** 追記案だけを見て、受け皿の上限と現行の字数を確認しなかった。kim の貼り直し1回が余計に発生。

**How to apply:**
- 組織指示の追記案を作る時は、システムプロンプトの organizationInstructions（現行全文）＋追記の字数を `node -e` で数える。2,800字を超えるなら「追記」ではなく「全文の短縮版（Ctrl+A→貼り替え）」を Google ドキュメントで渡し、字数を文書冒頭に書く。
- 将来の追記余白（目安 500字以上）を残す。詳細は Drive・ONBOARDING・~/.claude/orgiast-mission.md 側へ逃がし、組織指示は1項目1〜2行。
- 関連: [[feedback_handoff_regret_root_cause_every_time]]
