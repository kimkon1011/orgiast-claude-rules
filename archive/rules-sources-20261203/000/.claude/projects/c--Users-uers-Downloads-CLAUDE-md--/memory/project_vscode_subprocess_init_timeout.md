---
name: project_vscode_subprocess_init_timeout
description: VSCode拡張「Subprocess initialization did not complete within 60000ms」の実因と自動対策(process-hygiene vscode-claude-idle)
metadata:
  node_type: memory
  type: project
  originSessionId: 037ac2c3-e498-41dd-a65f-803bf2e3bb30
  modified: 2026-10-02T09:56:39.519Z
---

VSCode 拡張の「Subprocess initialization did not complete within 60000ms — check authentication and network connectivity」は、2026-09-28 の実測では認証・ネットワークではなかった。スリープから復帰した直後に、放置タブの claude.exe（20個超、1個あたり約150MB・CPU約10%/core）が一斉に再開して event-loop-stall を起こし（ログでは `likely sleep/wake`）、そのタイミングで開いた新規タブの起動が間に合わなかった。証拠は `%APPDATA%\Code\logs\<日時>\window1\exthost\Anthropic.claude-code\Claude VSCode.log`。

**Why:** タブを開いたままにすると claude.exe が常駐し続け、PCを復帰させるたびに詰まりが再発する。

**How to apply:**
- 2026-10-02 PR #613 で毎時タスク `OrgiastProcessHygiene` に「vscode-claude-idle」を追加した。180分動きのないものを停止し、スリープ復帰の1分後にも実行する。止めたタブは次の送信で再開する。
- 判定材料は `~/.claude/sessions/<pid>.json`（status busy/idle、statusUpdatedAt、startedAt、sessionId）。PID と状態を対応づける正本として、ほかの用途にも使える。
- 再発したら、まず上記ログで event-loop-stall を確認する。次に `node tools/process-hygiene.mjs --dry-run` で候補を確認する。
- 関連: [[feedback_classifier_coexistence_bash_rules]]（サブエージェントへの一括委譲「PR・マージ・反映・kill」は classifier に拒否された。kim の明示指示の後、本体が1手順ずつ実行して通った）
