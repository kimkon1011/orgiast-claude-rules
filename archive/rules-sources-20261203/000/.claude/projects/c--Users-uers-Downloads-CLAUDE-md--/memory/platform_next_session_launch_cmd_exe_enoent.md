---
name: platform-next-session-launch-cmd-exe-enoent
description: "next-session-launch.mjs の spawn cmd.exe ENOENT の真因は cwd 不在（2026-09-25 実測で確定）。素の cmd.exe は実在 cwd で exit=0。サンドボックス説は誤診。退避は code.cmd 直叩き"
metadata: 
  node_type: memory
  type: reference
  originSessionId: fa112a9c-b9a2-4b69-9bb6-3fe8bb680fd6
  modified: 2026-09-24T18:19:20.686Z
---

`orgiast-claude-rules/tools/next-session-launch.mjs` の `spawn cmd.exe ENOENT` は
**cmd.exe が見つからない意味ではない。真因は spawn に渡した `options.cwd` が存在しないこと**
（2026-09-25 実測で確定・PR #553）。

**決定的な実測**（`runs/2026-09-25-11.diag-spawn.mjs`, node v24.14.1 / win32）:

| 条件 | 結果 |
|---|---|
| 素の `cmd.exe` + 実在 cwd | `ok exit=0` |
| 素の `cmd.exe` + **不在 cwd** | `error code=ENOENT path=cmd.exe syscall=spawn cmd.exe` |
| `C:\WINDOWS\system32\cmd.exe`（ComSpec 値）/ `C:\Windows\System32\cmd.exe` | どちらも ok |

→ **「Claude Code のサンドボックスが cmd.exe を塞いでいる」説（PR #435/#450 の前提）は現在の環境では再現しない。**
Node は cwd 不在でも ENOENT を返し、`error.path` が exe を指すため誤診を招く。

**修正の系譜**: PR #461 が handoff/current の cwd 解析（`-->` まで呑む正規表現）を直し、
PR #553 が残穴——①`--cwd` の無検証 ②ENOENT なら常に出す誤誘導の PowerShell 退避——を
`resolveLaunchCwd` で塞いだ。**「spawn に渡す cwd は必ず実在する」を spawn 境界の不変条件として扱う。**

**How to apply:**
- `spawn <exe> ENOENT` を見たら PATH・ComSpec・sandbox より先に **options.cwd の実在**を疑う
- 退避が要るのは「cwd は実在するのに spawn が ENOENT/spawn で落ちた」時だけ。
  cwd 不在の時に code.cmd を直叩きすると、**cwd を失ったまま別フォルダでセッションが開く**二次被害になる
- どうしても手で開く時のコマンド（cwd を自分で正しく指定すること）:
  `& "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd" --open-url "vscode://Anthropic.claude-code/open?prompt=%2Fsession-start"`

関連: [[feedback_next_session_launch_fails_with_cmd_enoent]] [[feedback_never_handoff_doable_work]]
