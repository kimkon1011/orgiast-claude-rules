---
name: feedback-cross-pc-handoff-wait-one-poll-cycle
description: "別PCの Claude へ「kim が貼って」と手渡す前に、相手側の受信経路（Discord #claude-code／fleet-inbox）を再照会し、相手のポーリング周期 1 回分（10 分）待つ。画面の Active 0 は「読まない」の証拠ではない（2026-10-09 cr-PC で手渡し直後に相手が自走していた）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 575510cc-0575-4591-8248-674da6a4224d
  modified: 2026-10-09T14:12:00.721Z
---

**他PCの Claude への手渡しは、相手の受信経路を当ターンで再照会し、ポーリング 1 周期（10 分）待ってからにする。**

2026-10-09: cr-PC（cr@orgiast.jp）の VS Code スクリーンショットが「Active 0・21:05 の待機メッセージ」だったので「cr-PC は自分からは読まない」と断定し、kim に「cr-PC の入力欄に 1 行貼って」と手渡した。直後（22:40）に cr-PC は Discord #claude-code を自分で読んで次の判断依頼を投稿していた＝手渡しは不要だった（handoff-regret）。

**Why:** 別アカウントの Claude は別のセッション・別のタイマーで Discord を読みに来る。1 枚のスクリーンショットは「そのタブがその瞬間 idle」しか示さない。Claude 側の履歴に相手の活動が無いことは、相手が止まっている証拠にならない（§1.1「Claude 側ログの不在は外部システムの不在の証拠ではない」の同型）。

**How to apply:**
- 手渡し前に ① `mcp__claude_ai_Discord__list_messages`（#claude-code、最後の自分の投稿 id 以降）② `~/.claude/fleet-inbox/` の新着 を照会し、どちらも無ければ **10 分後にもう一度**照会してから手渡す。
- 相手に enroll 済み（fleet-sheet.env あり）なら fleet-mail `--send --to <label> --kind note --wait 600` で届くので手渡し不要。
- 手渡す場合も「相手が自走したら取り消す」前提で、次ターンで必ず再照会する。
- 関連: [[project-cr-pc-handover-and-cross-pc-comms-gap]] [[feedback-handoff-regret-root-cause-every-time]] [[feedback-prove-necessity-before-asking-user]]
