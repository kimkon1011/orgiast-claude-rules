---
name: platform-orphan-wsh-dialog-from-temp-vbs
description: 身に覚えのない「スクリプト ファイルが見つかりません」ダイアログは過去セッションの Temp テスト VBS の残骸。発生源の特定手順つき
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c1f11efe-c704-4a16-835b-69b01839055d
  modified: 2026-09-06T03:43:04.759Z
---

Temp に検証用の `.vbs` を作り `wscript.exe //nologo` で起動したあと、同じセッションの後片付けで
その `.vbs` を消すと、**wscript プロセスだけが生き残り「スクリプト ファイルが見つかりません」の
モーダルダイアログを何日も表示し続ける**。user は数日後にそれを見て「何かのエラー」として持ち込む。
2026-09-01 の hidden 実行の文字コード調査（`test-hidden-enc.vbs`）で実際に発生し、2026-09-06 に
user の画面へ出た。ダイアログは常駐タスクでも侵入でもなく、単なる孤児プロセス。

**Why:** `WScript.Shell.Run(..., 0, True)` は子の終了を待つので wscript は長く生き、その間に
`rm` で本体を消すと WSH がファイルを見失う。GUI ダイアログなのでログにも残らず、
Application イベントログにも WSH プロバイダの記録は出ない（＝ログを探しても何も出ないのが正常）。

**How to apply:**
- 検証で Temp に VBS/スクリプトを置いて起動したら、**後片付けの前に起動したプロセスの終了を確認する**。
  消してから待つ順序にしない。理想は `-WindowStyle Hidden` の PowerShell 直起動で VBS を挟まない。
- 出所不明のダイアログ／プロセスの発生源は、この順で潰すと数分で確定する:
  1. `Get-ScheduledTask | ? { $_.Actions.Execute -match 'wscript|cscript' }` — 常駐登録があるか
  2. `HKCU|HKLM:\...\CurrentVersion\Run` と `RunOnce`、スタートアップフォルダ2箇所
  3. Claude の **Grep tool** で `~/.claude` を全文検索（`bash grep -rl` は 2 分でタイムアウトする）
  4. `Get-CimInstance Win32_Process -Filter "Name='wscript.exe'"` で `CommandLine` と `CreationDate`
     — 起動時刻が transcript のツール実行時刻と一致すれば、そのセッションが犯人
- 1〜3 のどれにも登録が無ければ**再発しない**。OK を押して終わりで、削除も設定変更も不要。

関連: [[feedback_hidden_runner_shared_log_kills_concurrent_tasks]]
