---
name: feedback-prefer-claude-app-push-over-discord
description: kim への報告は Discord DM より Claude アプリのスマホ通知(PushNotification)を優先してほしい(2026-11-01)
metadata:
  node_type: memory
  type: feedback
  originSessionId: 856b07b4-23db-4c93-8b8b-12644228da43
  modified: 2026-11-02T08:02:37.769Z
---

kim への報告は Discord DM より、Claude アプリのスマホ通知（Galaxy に「Claude」名で届くもの）を優先する。

**Why:** 2026-11-01 kim 本人の指示。「discordよりも、今後こういう通知で報告してくれたほうがよい」。

**How to apply:**
- 対話セッション（Remote Control 接続中）では PushNotification ツールで送る。2026-11-01 kim-PC から送り、kim が「届いた」と確認済み。
- `claude -p` からの PushNotification は「this terminal is active」で送られない（2026-11-01 実測）。無人処理からはクラウド routine `trig_01LmmkjNazcVuLTAYsRmJLH5`「kim スマホ通知リレー（API 実行専用・スケジュールなし）」を RemoteTrigger run + body `{"text": 本文}` で叩く（Haiku、約13秒、`Mobile push requested.` 実測）。上限は同一 routine 30回/時・アカウント 100回/時、日次上限なし（code.claude.com/docs/en/routines）。
- 他アカウント分は、全 PC の notify-kim が同じ Bot で kim へ DM する性質を使い、kim-PC の `tools/kim-push-relay.mjs`（タスク OrgiastKimPushRelay、10分ごと）が Bot↔kim の DM を読んで中継する。要対応・警告は即時、残りは 8:00/18:00 にまとめて1通。Discord 側は deliverKim の `flags: 4096`（サイレント送信）で記録だけ残し、スマホでは鳴らさない。実装は 2026-11-01 セッション 856b07b4 が担当（PR #1376 本体・#1381 非管理者登録・#1382 成功判定・#1383 早期停止と混雑対策）。
- 実測の落とし穴（2026-11-01）: ①中継の子 `claude -p` は hook ありだと3分半＋終了しない→`disableAllHooks`。②タスクスケジューラ環境では子が RemoteTrigger 後も終了しない→stdout の `"session_id"` で成功判定し子を taskkill（stopWhen）。③kim-PC はタスク時に過負荷で、wscript→node 約4分、claude.exe 起動だけで約2分、送信まで 565 秒→timeout 840 秒・タスク制限 20 分。④AtStartup トリガーは非管理者で Access is denied→Once+PT10M。⑤claude.ai の Discord コネクタ2つは kim 宛 DM を作る Bot と別 Bot で DM を読めない（403 Missing Access）、read_dm はユーザートークン未設定。⑥`ENABLE_CLAUDEAI_MCP_SERVERS=false` + `--strict-mcp-config` は対話環境では動く（55秒）が、**タスクスケジューラ環境では RemoteTrigger が呼ばれない**（2/2 失敗、MCP ありは 2/2 成功）→ PR #1385 で撤回。対話セッションからの手動確認だけで無人経路を「動く」と判定しない。⑦見張り（Monitor）の条件に、開始前から既に成り立っている値（例: failures=2）を使うと即発火して誤判定する。開始時点の値と比べる。
- 2026-11-01 19:50 JST、別セッション（97ff1eb0）でも kim が同じ依頼を繰り返した：「Discord の通知をなくして Claude の通知に切り替えてほしい。ほかのセッションでも伝えた。ほぼ見ていない」。**依頼は複数回出ている。最優先で完了させる。**
- 実測（2026-11-01）：kim 宛 Discord DM は直近7日で 2,390件（約340件/日）、kim の発信は0件。最多は fleet-mail-watchdog の「別のパソコン…」で928件。notifyKim/deliverKim を呼ぶのは63ファイル、`delivered==='dm'` 等で成否を判定しているのは41ファイル。新しい配信先を足すなら、成否判定を全部そろえる。
- 注意：sga-autopilot の DM 受付（OrgiastSgaDmWatch、「残枠」「支出 ○○ 金額」）は kim の Discord DM を**入力窓口**として読む。送信を止めても入力窓口は残すか、代わりの窓口を用意する。
- PR #1279（kim-inbox 台帳への付け替え）は 2026-11-01 時点で OPEN・未マージ。
- 2026-11-02 kim「要対応を開いても何を対応したらいいか分からない」。DM 原文の転送では、要対応の大半が機械向け報告（自動起票済み・件数だけの集計・【写し】）だった。PR #1399 で安価 LLM による分類を入れ、「【やること】→ 操作／期限／元の連絡」だけを送るようにした。kim 宛ての通知は、**開いた1画面で何をどこで答えるかが分かる形**にする。原文の転送は禁止。
- 関連: [[feedback-critical-event-dual-notify]]
