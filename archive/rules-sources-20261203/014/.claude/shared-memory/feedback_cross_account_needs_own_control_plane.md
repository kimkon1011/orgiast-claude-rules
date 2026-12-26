---
name: feedback-cross-account-needs-own-control-plane
description: Claude Code の組み込み cross-session(ListAgents/SendMessage/Remote Control)は同一アカウントしかアドレスできない。別アカウントPCの操作・状況把握・指示は自前の管制面(fleet-directives.json + fleet-agent.mjs)でやる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f55f1901-669c-40e8-8184-4959f6e6d330
  modified: 2026-09-02T11:10:00.767Z
---

**別アカウント（seisaku-team@orgiast.jp 等）のPCの Claude Code は、Claude の組み込み機能では操作できない。**
2026-09-02 実測（kim-PC）: `ListAgents` に出るのは**同一アカウント・同一マシンのセッションだけ**（9本。cross-machine の行は0）。
`SendMessage` の宛先も同じ範囲。Remote Control も対象は「**自分のアカウントの**別セッション」。
→ 横断管理を頼まれたら、組み込み機能を探す時間を使わず**自前の管制面**を前提に設計する。

**Why:** kim「他のアカウントのパソコンの Claude Code を動かしたり通信して状況を把握して指示を出したりできないのかな」
に対して、組み込みで解こうとすると必ず行き止まる。実体はリポ直下の JSON を各PCが raw から取りに来る形。

**How to apply:**
- 実装と運用の正本は **ONBOARDING §1.15.2**（全PCへ自動 pull されるのでここに書く。memory は伝播しない → [[feedback_machine_local_decisions_must_be_pushed]]）
- 2本立て: `fleet-command.json`（1日1回03:15・許可済み5タスク）と **`fleet-directives.json`（15分・`status`/`prompt`/`enable-auto-session`）**
- 送信は `tools/fleet-directive-send.mjs --why "<理由>" --body-file <file>`。`--why` 必須、argv 直渡し禁止
- 🛑 `prompt` と `enable-auto-session` は **そのPCの人の1回の承諾**（`~/.claude/fleet-agent-optin.json`）が必須。
  未承諾PCには「指示内容＋承諾コマンド」を1回出すだけで**実行しない**。緩めると §1.1 の上限違反
- 指示本文は `spawn(claudeExe, ['-p', body], {shell:false})` の argv 1要素。**実行ファイルは指示側から選べない**設計を崩さない

関連: [[feedback_minimize_user_work_absolute]] [[project_fleet_liveness_classification]] [[project_orgiast_keyserve]]
