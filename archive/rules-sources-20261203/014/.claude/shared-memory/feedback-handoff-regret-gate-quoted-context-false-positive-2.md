---
status: PROMOTE
count: 15
name: feedback-handoff-regret-gate-quoted-context-false-positive-2
description: handoff-regret-gate が headless 再開セッションの貼り込みコンテキスト（autopilot skill 説明文に含まれる orgiast-claude-rules の絶対パス）を『user への手渡し』と誤判定する偽陽性。2026-09-29 実測・2例目
metadata:
  node_type: memory
  type: feedback
  originSessionId: c9be3071-06a6-40c3-9746-5c6c7c02ef2d
  modified: 2026-09-28T18:11:13.567Z
---

# handoff-regret-gate の偽陽性（2例目: skill 説明文の引用パス）

**事象（2026-09-29 / 停滞セッション 66b25e09 の headless 再開）**: orgiast-claude-rules に push し PR #594 を作成して完了報告したら `[HANDOFF-REGRET] user に手渡した作業（/orgiast-claude-rules）を、その後 Claude 自身が実行できています` で block。実際に 管理者 へ手渡した作業は 0 件。同時に `next-action-gate` が「管理者 への手渡しが2件以上」と誤算した。

**原因**: headless 再開プロンプトには autopilot skill の説明文が丸ごと貼り込まれる。その中に `<repo>` = `orgiast-claude-rules` の絶対パスが含まれ、gate がこれを手渡し対象として登録する。ゲートは「marker 直近テキストのパス = user 宛」と文字列で仮定しており、引用 span を除外できない。1例目（2026-09-28・provider-budget.json）と同根。

**Why**: 誤検知のたびに「実際は手渡していない」ことの説明コストが発生する。headless 再開セッションは毎回この貼り込みを伴うため、再発率が高い。

**How to apply:**
- この block が出たら作業をやり直さず、実手渡し件数（通常 0）を確認して `[再発防止]` に「引用コンテキスト由来の偽陽性」と書き通過する。
- 併せて `next-action-gate` の「2件以上」も同根で水増しされる点を明記する（本セッションの場合、購買部 PR の pendingQuestion は前セッション以前からの既存分で、本セッションの新規手渡しではない）。
- 恒久修正（引用 span の除外、または「Claude 側」文言の否定判定）は orgiast-main の gate 修正として別目的で扱う。本件では未実施。
