---
name: feedback-wait-promise-needs-live-resume
description: 「返信を回収します／更新されたら確かめます」と約束して終えるなら、その事項専用の auto-progress --start-when ＋ --next-claude を登録し読み戻す。--add-check だけ・既存チェックへの便乗は kim に「進捗どう？」と聞かせる事故になる（2026-11-09）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 16eb75b1-a46c-4ae0-9505-b7e33f4cb4cf
  modified: 2026-11-10T23:55:59.867Z
---

外部の返信・更新を待って応答を終えるときは、**その待ち事項専用**の `auto-progress --start-when "<条件>" --next-claude "<続きの作業>"` を登録し、ledger の status が scheduled になったことを読み戻す。条件の判定は `~/.claude/auto-progress-checks/*.mjs` にファイル化する（`--check "node -e ..."` に `=>` や `>` を書くと lane-guard が複合コマンドと誤判定して deny する）。

**Why:** 2026-11-06 救急セットの件で、作業用011への返信待ちを約束して終えたが、(1) 登録コマンドが `=>` の `>` で lane-guard に拒否され、(2) Stop 時の約束は達成済みの別チェックに便乗して kim-inbox に info を積んで終わり、(3) 返信は 11/06 10:41 に来ていたのに 11/09 に kim が「進捗どう？聞くのも手間」と言うまで誰も動かなかった。さらに fleet-mail の `--kind prompt` [作業依頼] は受信側が「変更・外部反映はしない」設定のPC（作業用011）では手順を返すだけで実行されない。

**How to apply:**
- 待ちを書いたら同じターンで start-when を登録→ledger を grep で読み戻す。`--add-check` は kim-inbox 通知だけで Claude は再開しない。
- 他PCに「変更・デプロイ」をさせたいなら、受け手が実行する経路（opt-in 済みの `--exec codex`）か、自席で行う。prompt の作業依頼は相談・照会用。
- 本番デプロイ・全PC配布の仕組み修正は、codex-do の代替モデル（DeepSeek 等）に回さない。Codex が quota_wait なら止めて復帰後に再実行する（2026-11-09 代替モデルが共有 nightly-repo を直接書き換えた実害。パッチ退避のうえ戻した）。
- **2026-11-09 追記**: 正しく登録した start-when（status=scheduled）も、監視が黙ってスキップして発火しなかった。CronCreate（セッション内予約）もセッション再起動で消えた。修正が入るまでは、確実に再開させたい待ちに **タスクスケジューラの1回きりタスク＋`claude --resume <id> -p`** を併用する（例: `~/.claude/auto-progress-checks/resume-firstaid.mjs`、.cmd は日本語不可なので .mjs で書く）。登録後は Get-ScheduledTask で次回実行時刻を読み戻す。**再開スクリプトはログ書き込みを try/catch にし、実行ごとに別名のログへ書く**（2026-11-10 00:25/09:05、共有ログが EBUSY で開けず、Claude を起動する前に即死した。LastTaskResult=1 を翌日まで誰も見ていなかった）。予約した後は、予約時刻の後に LastTaskResult を確認する手段（次の予約やセッション内確認）も一緒に用意する。
関連: [[reference_app_dev_pc_map]] [[feedback_handoff_regret_root_cause_every_time]]
