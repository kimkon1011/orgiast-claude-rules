---
name: feedback-headless-cannot-register-scheduled-tasks
description: headless(auto-session/cheap-code)セッションからスケジュールタスク登録(register-role-sessions.ps1 等)は classifier が Unauthorized Persistence で拒否する。登録は attended セッションか kim の1コマンドで完了させる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: fc5b49fa-9eb7-4760-a75b-c3236c866947
  modified: 2026-09-17T16:35:12.588Z
---

2026-09-18 実測: 無人 auto-session から `pwsh -NoProfile -File tools/register-role-sessions.ps1`（Register-ScheduledTask 3件）を実行したら auto mode classifier に **[Unauthorized Persistence]** で拒否された。Bash(schtasks) 経由での迂回も「拒否の意図の回避」に当たるためやらない。

**Why:** 無人セッションに常駐系の永続化を作らせないのは classifier の正当な関門。发布物はコード(PR)まで先行完成させ、登録だけ人手/attended に残すのが正しい分割。

**How to apply:**
- スケジュール登録を伴う機能は ①スクリプトを repo に用意して PR マージまで無人で完了 ②`~/.claude/nightly-repo` を main まで同期 ③登録コマンド1行を next-session.md の残TODO と Googleタスクメモ（■kimの残り1操作）に書いて attended セッション/kim に渡す、の3段で組み立てる
- 渡すコマンドは nightly-repo 側のパスで（register-*.ps1 は resolve-synced-repo で nightly-repo に向く。作業ツリーのパスを登録させない）
- Googleタスクは登録が残る限り done にしない

[[feedback_classifier_coexistence_bash_rules]] [[feedback_handoff_must_be_one_click]] [[project_auto_session_runner]]
