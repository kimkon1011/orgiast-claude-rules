---
name: fleet-mail-display-artifact-cleaned-1123
description: 014DELL の expired fleet-mail 2件を未完了表示から除去・readAt 追記済み
metadata:
  type: feedback
---

2026-11-23 自動セッションで fleet-mail 未完了2件（mail-1795277827938-8577671e / mail-1795276946500-19cae6c5）を調査・処理。

両件とも 2026-11-21 に kim-PC から 014DELL 宛の cursor-agent-run-counts 設定依頼。既に expired/failed 状態で、実タスクは 2026-11-22 07:09 に別セッションで完了済み（[[project-cursor-runcounts-014-registered-1122]]）。

**Why:** --ack が terminal status（expired/failed）には効かないため、SessionStart の未完了表示に残り続けていた。実害はないが目障りで、毎時起動のスキップにも費用がかかっていた。

**How to apply:** 同種の expired/failed fleet-mail が未完了表示に残っている場合は:
1. 実タスクが別経路で完了済みかを確認（memory / reports / schtasks / 実ファイル）
2. 両方の mail JSON に readAt を追記
3. next-session.md の行を完了に更新
4. 必要なら memory に記録

## 索引の要約
- expired fleet-mail 2件の未完了表示除去・readAt 追記（2026-11-23）
