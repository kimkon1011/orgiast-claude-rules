---
name: feedback-rc-offline-rows-are-stale
description: ListAgents の Remote Control 行が全部 offline でも「RC が壊れている」証拠にはならない。生死は VSCode 拡張ログの remote-bridge 行で判定する
metadata:
  type: feedback
---

`ListAgents` の `· Remote Control ·` 行は claude.ai 側のセッション記録の一覧で、**過去に作られたものがそのまま残り続ける**。全行が `offline` でも、それは「いま接続が無い」証拠にならない。

**Why:** 2026-09-24、31 本の interactive セッションが動いている状態で RC 行が全部 offline だったため「RC が全断している」と kim に報告した。直後に VSCode 拡張のログを見たら同日 19:15 に `[remote-bridge] v2 transport connected` / `[bridge:sdk] State change: connected` があり、接続は生きていた。誤報。

**How to apply:**
- RC の生死は `AppData/Roaming/Code/logs/<最新>/window1/exthost/Anthropic.claude-code/Claude VSCode.log` を `remote-bridge|bridge:sdk` で grep して判定する。`State change: connected` / `Fetched bridge credentials` があれば生きている。
- ログのディレクトリは**最新の日付フォルダに Claude VSCode.log が無いことがある**（窓ごとに作られるため）。全日付を走査して実在する最新を選ぶこと。
- `claude agents --json` の `name`（`claude-md-xx`）は**ローカルのエージェント名**で、スマホに出る RC 表示名とは別物。混同しない。
- **2026-10-18 実測: RC が「消えた」のは Claude のセッションプロセスが終了したため。** VSCode の Extension host（pid 19620）は 10/18 07:31 から 10/19 03:34 まで一度も再起動していないのに、Claude 側のセッションは 11:02Z（20:02 JST）にプロセスが落ち、次のプロセスが同じ transcript を再開した（再開直後に「前のセッションで未完了の background task」通知）。Extension host が生きていても、Claude プロセスが終われば bridge は切れる。RC は機能削除ではなくセッション寿命に紐づく。
- **判定は `CCRClient: Heartbeat sent` の最終時刻**。生きていれば数十秒おきに出続ける。2026-10-19 03:54 JST 時点で heartbeat 継続＝接続中。`remote-bridge` 行だけだと送信時しか出ないため、ハートビートの方が確実。
- **落とし穴**: `Claude VSCode.log` は output channel が開き直されるまで **0 バイトのまま**になることがある（10/18 17:43〜10/19 00:27 が実測で 0 バイト）。この間の切断理由はログに残らない。「ログが無い＝イベントが無かった」ではない。
- 関連: [[project-mobile-sessions-vscode-tabs]] [[feedback-external-state-needs-direct-query]]
