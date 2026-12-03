---
name: project-pc-saturated-by-scheduled-tasks
description: kim-PC の Claude Code 初期化タイムアウトは未解決。計測が10倍ばらつくので単発計測で原因を断定してはいけない
metadata:
  node_type: memory
  type: project
  originSessionId: 41fa1fc5-02da-40f5-978d-c77316a20859
  modified: 2026-10-02T08:32:45.898Z
---

2026-10-02 時点で **未解決**。kim-PC(DESKTOP-2D0R4LI) の `Subprocess initialization did not complete within 60000ms`。

**最大の教訓: このPCでは単発計測で原因を断定してはいけない。** 同一条件の `claude -p "ok" --model haiku` の実測が **80 / 360 / 562 / 416 / 907秒** と10倍以上ばらついた。セッション中に「hook が原因」「スケジュールタスクが真因」と2回断定して2回とも覆した。対策を入れた直後の1回の計測で良くなった/悪くなったを判断せず、最低3回測って中央値を見るか、CPU が落ち着いた状態で測ること。3秒の CPU サンプリングすら120秒でタイムアウトする負荷状態では、どんな計測も信用できない。

**切り分けの実測値（この順に潰した）**
- SessionStart hook 29本・宣言 timeout 合計299秒 → 6本同期(36秒)+23本 bg-launch 化 → **効果なし**（hook ゼロの設定のほうが遅かった: 360秒）
- 未認証 MCP コネクタ10個 → kim は接続しておらず、`productivity` プラグインのアカウント同期由来。**原因ではない**
- 取り残し node プロセス（gemini-mcp-tool 13組26本・3〜4.5日前の `node --test` 8本）→ 掃除で node 42→11本。**一時的に改善するが数分で元に戻る**
- Defender リアルタイム保護（除外ゼロ・ScanAvgCPULoadFactor 50）→ 除外追加+20に変更 → 起動 562秒→**416秒**（約26%改善、決定打ではない）
- タスクスケジューラ33個。高頻度: FleetMail **2分**、ThermalGuard **5分**、FeedbackIntakeFast/BoothFeedbackIntake **10分**、FleetAgent 15分、Autopilot 30分。うち auto-session / fleet-agent 系は **Claude セッション自体を起動する**

**確実に言えること（これだけ）**
- 起動は5回とも60秒上限を大幅超過（最短80秒）。測定中ずっと CPU 90〜100%
- claude プロセスは掃除しても **13→32→34本** と数分で戻る。高頻度タスク4本(FleetMail 2分/ThermalGuard 5分/FeedbackIntakeFast・BoothFeedbackIntake 10分)を無効化しても増加は止まらなかった＝**この4本は増加の主因ではない**
- 増やしている犯人は未特定。候補は `auto-session.mjs` / `auto-session-executor.mjs` / `next-session-launch.mjs` / `fleet-agent.mjs`（いずれも claude を spawn する）
- 未検証: 再起動（6.8日前のプロセス残留・WmiPrvSE が CPU 237% の暴走状態だったので、最初に試すべきだった）

**付随して判明**
- `~/.claude/cost-loop-parse-cache.json` が 60MB。SessionStart hook の `claude-cost-reporter.mjs` が毎回パースしている
- autopilot は `status: paused / needs_kim` で、購買部アプリの滞留PRについて kim の回答待ちのまま放置されていた
- `~/.claude` 配下への書き込み・プロセス停止スクリプトの作成は auto mode classifier が **Self-Modification / Interfere With Workloads** で拒否する。この種の対処は kim の手で実行してもらうしかない

関連: [[feedback-classifier-coexistence-bash-rules]] [[feedback-handoff-regret-root-cause-every-time]]
