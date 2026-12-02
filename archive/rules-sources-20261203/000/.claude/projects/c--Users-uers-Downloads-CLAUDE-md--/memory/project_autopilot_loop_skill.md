---
name: project_autopilot_loop_skill
description: "/autopilot skill(自律ループ+番犬+Discord判断回収)を 2026-09-21 に PR#499 で main 導入。使い方・上限・kim の判断経路・既知の弱点"
metadata: 
  node_type: memory
  type: project
  originSessionId: d8e8fd68-795e-45db-8e3d-20500ad15c29
  modified: 2026-09-21T06:17:37.662Z
---

2026-09-21、`/autopilot` を orgiast-claude-rules に導入(PR #499、main マージ済み)。kim の狙いは「セッション開閉の手間ゼロ・目的を与えたら施策を自動生成→Codex 実行→記録、kim は Discord で判断だけ返す・無意味ループのコスト監視・全 PC で使える」。

- 起動: `/autopilot start "<目的>"`(status/stop/pause/resume あり)。/loop 自律モードで `tools/autopilot-tick.mjs pre → 施策1件 → codex-do 委譲 → post → ScheduleWakeup` を繰り返す。
- 上限既定: 日20周・日6時間・noop連続3・総200周。超えると自動一時停止し `notify-kim` で DM(hostname 付き)。日次ダイジェスト DM も同経路。
- kim の判断: DM か制御チャンネル(`~/.claude/orgiast-autopilot-channel-id.txt`、無ければ inbox チャンネル)に「続けて/止めて/一時停止/目的変更: …」と返すだけ。kim の userId の発言のみ有効。
- 無人運転: `tools/autopilot-run.mjs`(ヘッドレス1周)+ `register-autopilot-task.ps1`(OrgiastAutopilot 30分間隔、登録は任意・未登録)。
- 配布: setup-manifest の `tool:autopilot-tick` / `skill:autopilot` は **optional**(main 未マージのファイルを required にすると clean-install CI が鶏卵で必ず落ちる。repair は severity 無関係に走るので配布動作は同じ)。

**Why:** 経路1(VSCode/CLI 内 /loop)は画面を開けたまま・スリープ不可が前提。kim はコスト暴走を最も嫌うので上限と番犬を先に入れた。
**How to apply:** kim が「自動で回して」「ループで進めて」と言ったら `/autopilot start`。弱点: `handoff` は AUTOPILOT_HOME に関係なく本物の `~/.claude/next-session.md` を上書きする(smoke で1回上書き→bak から復旧済み)。テスト目的で handoff を叩かない。関連: [[feedback_split_sessions_per_task]] [[feedback_cost_effectiveness_first]]
