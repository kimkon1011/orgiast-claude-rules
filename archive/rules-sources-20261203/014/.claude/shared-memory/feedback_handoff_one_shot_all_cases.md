---
name: feedback_handoff_one_shot_all_cases
description: 別PCなど kim が貼る作業は「1回貼れば全部直る」完成品にする。結果を見てから次の貼り付けを出す往復は禁止。Claude の効率より kim の手間を優先（kim 2026-10-10 厳命）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e1819d47-1188-491a-bdde-afed981f901f
  modified: 2026-10-10T12:11:27.801Z
---

kim に何かを貼ってもらう・操作してもらうときは、起こり得るケースを先に全部スクリプトに組み込み、**1回の貼り付けで最後まで直る**ものを渡す。結果を見てから「次はこれを貼って」と追加で渡す往復は禁止。

**Why:** 2026-10-10 fleet-mail の司令塔化で、承諾コマンド → fleet-fix-now → git 不在 → 鍵未配布 → ラベル重複 → ログイン切れ…と1件ずつ判明するたびに貼り付けを追加で頼み、kim が5〜6回往復した。kim「いちいち言わなくても一回でやってよ。何回も橋渡しさせないで。Claude code の効率よりも優先して」。

**How to apply:**
- 渡す前に、失敗し得る前提（git/node/winget の有無、鍵ファイル、ラベル重複、claude/codex のログイン切れ、タスク未登録、別ユーザーで実行）を列挙し、検出→自動修復→OAuth だけはその場でブラウザを開く、までを1本に入れる（例: tools/fleet-fix-now.ps1 v3）。
- 最後に自己テストを入れ、結果は fleet-mail で kim-PC へ自動送信させる（画面を撮って送らせない）。
- 秘密（enroll トークン）が要るPCは、そのPC専用の1行に `-Enroll` で埋め込んで同じ1行にまとめる。
- 1台ずつ様子見せず、対象全PC分の1行を最初の1回で全部出す。

関連: [[feedback_minimize_user_work_absolute]] [[project_fleet_mail_cross_pc_messaging]]
