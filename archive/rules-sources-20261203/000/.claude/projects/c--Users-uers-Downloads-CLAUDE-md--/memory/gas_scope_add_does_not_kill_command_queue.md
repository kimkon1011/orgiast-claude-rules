---
name: gas-scope-add-does-not-kill-command-queue
description: GAS の oauthScopes に新スコープを足しても既存トリガー/コマンドキューは止まらない。その新スコープを使う API 呼び出しだけが拒否される(2026-09-18 実測)
metadata: 
  node_type: memory
  type: project
  originSessionId: f9a513d9-35cc-482e-8358-220298de4b68
  modified: 2026-09-18T06:25:32.549Z
---

GAS の `appsscript.json` に新しい oauthScope を足して `clasp push` しても、**既存の time-based トリガー（コマンドキューの 1 分トリガー含む）は動き続ける**。止まるのは「その新スコープを実際に使う呼び出し」だけで、例外メッセージで落ちる。

2026-09-18 ブース制作アプリで実測:
- `https://www.googleapis.com/auth/calendar` を追加して push
- `CaseMeet_backfillAll({dryRun:true})`（Calendar を触らない）→ **正常完走**
- `CaseMeet_ensure('C0042')`（`Calendar.Events.insert` を呼ぶ）→
  `Exception: calendar.events.insert を呼び出す権限がありません。必要な権限: .../auth/calendar`

**Why:** 「スコープを足すと全部止まる」と思い込むと、push 自体を避けたり、user に不要な先回り再認可を頼んでしまう。実際は push は安全で、他機能は無傷のまま進められる。

**How to apply:** 新スコープを足す変更は、先に push して **その機能を使わない dryRun を1回流し、キューの生存を確認する**。そのうえで新スコープを使う呼び出しを1件だけ試し、認可エラーの実物を取ってから user に承認を頼む。承認依頼は「たぶん要る」ではなく実測エラーを根拠にする（[[feedback_prove_necessity_before_asking_user]]）。

再認可の導線は、スクリプトエディタではなくバインド先シートの**カスタムメニュー項目**を1つ足すのが非エンジニアには最短（`SpreadsheetApp.getUi()` を使う関数をメニューに登録すれば承認ダイアログが出る）。[[feedback_handoff_must_be_one_click]]

関連: [[feedback_gas_command_queue]]
