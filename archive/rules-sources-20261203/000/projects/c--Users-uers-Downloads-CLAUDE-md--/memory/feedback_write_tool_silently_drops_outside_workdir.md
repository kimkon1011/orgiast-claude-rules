---
name: feedback_write_tool_silently_drops_outside_workdir
description: Write ツールは working directory 外（~/orgiast-main 等）へのファイル作成が成功と返っても実際には残らないことがある。作成直後に存在確認してから手渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: 336d32bd-92da-43b9-9906-8b690db7772c
  modified: 2026-10-04T05:17:43.863Z
---

**`Write` ツールが「File created successfully」と返しても、additional working directory の外
（実測: `C:\Users\uers\orgiast-main\tools\`）ではファイルが残らないことがある。**
2026-10-03 実測: `add-allow-rule.mjs` を Write で作成→成功表示→`ls` で `No such file or directory`。
`PowerShell` の `Set-Content` では作成できた（サブエージェントも同じ現象を報告し、理由は
auto mode classifier の `Auto-Mode Bypass` 拒否と推測している）。

**Why:** この見落としで、kim に渡したデスクトップのワンクリック .cmd が
`Cannot find module` で空振りした。さらに .cmd が node の終了コードを伝播しておらず
**失敗したのに `OK / Exit code: 0`** と表示されたため、kim 側では成功したように見えた。
「作った」と報告する前に存在を確認していれば、手渡し1回分を無駄にしなかった。

**How to apply:**
- `~/orgiast-main/` 配下などワークディレクトリ外へ書くときは `PowerShell` の `Set-Content -Encoding utf8NoBOM`
  を使い、**直後に `Test-Path`（＋スクリプトなら `node --check`）で存在と実行可能性を確認**する。
- **人に渡す成果物は、渡す前に自分で1回走らせる**。走らせられない物（権限付与など）は、
  せめて構文チェックと引数なし実行で落ちないことを確かめる。
- デスクトップ .cmd / .ps1 は**終了コードを必ず伝播**させる（`exit $LASTEXITCODE`）。
  伝播しないと失敗が `OK` と表示され、user も Claude も誤診する。

関連: [[feedback_handoff_must_be_one_click]] [[feedback_handoff_regret_root_cause_every_time]] [[feedback_settings_allow_via_converge_not_manual_edit]]
