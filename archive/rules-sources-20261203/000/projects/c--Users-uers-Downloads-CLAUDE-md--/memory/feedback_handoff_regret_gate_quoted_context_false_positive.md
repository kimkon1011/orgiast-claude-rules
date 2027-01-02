---
name: feedback-handoff-regret-gate-quoted-context-false-positive
description: "handoff-regret-gate は headless 再開セッションで、引き継ぎコンテキスト（過去セッションの貼り込み文）内の [手渡し判定] ブロックに含まれるパスを「user 手渡し」と誤判定し、Claude が後からそのファイルを読むと発報する偽陽性を出す。2026-09-28 実測"
metadata:
  node_type: memory
  type: feedback
  originSessionId: ee5e13bd-7963-4e19-a32a-7f0cbc538c8b
  modified: 2026-09-27T18:16:24.362Z
---

# handoff-regret-gate は引用コンテキスト内の [手渡し判定] を偽陽性で拾う

**事象（2026-09-28 / 停滞セッション 218b8268 再開時）**: provider-budget.json の読み取りと 429 率集計（全工程 Claude 側・user 手作業 0）で完了報告したら `[HANDOFF-REGRET] user に手渡した作業（~/.claude/provider-budget.json）を…` で block された。実際には当該ファイルを user へ手渡した履歴は無い。

**原因**: `handoff-regret-gate.mjs:17` は transcript 全 entry から `[手渡し判定]` マーカーを探し、そのブロック内の絶対パス/`~/.claude/` パスを「手渡し対象」とみなす（:49-53）。headless 再開プロンプトには元セッションの全文が貼り込みで含まれるため、**引用文中の（Claude 側作業として書かれた）パスまで手渡し対象として登録され**、その後の正当な Read/Grep が「手渡した後に自分でやった」と判定される。

**Why**: ゲートは「marker 直近テキストのパス = user 宛」を文字列で仮定しており、(a) 引用・貼り込みコンテキスト、(b)「残作業はすべて Claude 側」と明記されたブロック、を区別できない。

**How to apply:**
- headless 再開セッションでこの偽陽性が出たら、実際の手渡し有無を確認し（大半は無い）、[再発防止] ブロックに「引用コンテキスト由来の偽陽性」と原因を書いて通過すればよい。作業自体をやり直す必要はない。
- ゲート側の恒久修正（引用 span の除外、または「Claude 側」文言の否定判定）は orgiast-main の gate 修正として別目的で扱う（本件では未実施・未確認のまま残す）。

関連: [[feedback-handoff-regret-root-cause-every-time]]
