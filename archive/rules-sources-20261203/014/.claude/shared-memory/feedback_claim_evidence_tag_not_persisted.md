---
name: feedback-claim-evidence-tag-not-persisted
description: "outbound-claim-evidence-gate の [CLAIM-EVIDENCE: …] を応答に書いても、そのテキストが transcript に残らず、ゲートが永久に block する（2026-11-04 実測・未修正）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: c6a31e7c-ec83-4d04-836c-07fa5fd5e1c0
  modified: 2026-11-04T12:23:00.822Z
---

2026-11-04 セッション c6a31e7c で、大平さん宛の Discord DM（tools/discord-dm.mjs）を送る際に、outbound-claim-evidence-gate で4回 block された。
- 本文の「発注しました」「発注済み」に対し、seisaku-team@ の送信済みを読み戻した `[CLAIM-EVIDENCE: … => gmail:<id>]` を3回書いた。
- transcript（~/.claude/projects/<proj>/<session>.jsonl）を調べると、タグを含む assistant テキストは1件も記録されていなかった（タグを含まない同じターンのテキストは残っていた）。
- state-claim-evidence.mjs の currentTurnEntries＋messageText で再現すると has tag=false。ターン区切りは正しかった。

**Why:** ゲートが transcript の assistant テキストだけを証拠源にしているが、角括弧タグ付きのテキストが transcript に書かれない（原因は未特定。ハーネス側の除去の可能性）。そのため、正しい読み戻し済みの送信でも通らない。

**追記（同日）**: kim の次の発言で始まった新しいターンで、同じタグを書いてから送ると通った（その後、リンク先シートの共有ゲートに止められたが、drive-share.mjs で通過し delivered）。block が続くのは、同じターン内で書き直したタグがログに残らないときに限られる可能性が高い。

**How to apply:** このゲートで2回 block されたら、タグを書き直し続けない。本文の言い回しを変えてすり抜けることもしない。gate-probe（currentTurnEntries で has tag を確認）で再現して報告し、ゲート修正（例: 証拠を `~/.claude/state/claim-evidence/<session>.jsonl` へ書く CLI を用意し、ゲートがそれを読む）を Codex に依頼する。関連: [[feedback_show_sent_content_in_chat]]
