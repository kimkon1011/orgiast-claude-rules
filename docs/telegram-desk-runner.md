# Telegram窓口の作業役

作業役の対象は `config/telegram-desk-runner.json` の `pcs` にある 004・008・011・014・015・018・019・999。2026年12月24日の kim の依頼「全部に作業役をいれて」で全PCに広げた。014 で許可されたのは窓口の作業役だけで、`OrgiastOrderPoll014` など止めてあるほかのタスクは止めたままにする。000 は専用の起動役を使うため常に対象外。番号なしの既存タスクには触れない。

Windows の setup converge が `tools/register-telegram-desk-runner.ps1 -Ensure` で `OrgiastTelegramDeskRunner<3桁のPC番号>` を登録する。5分ごとに `tools/telegram-desk-runner-start.mjs` を非表示で起動し、常駐中は重ねて起動しない。Node.js 24.2 以上（または 22.18 以上の 22 系）と claude.exe が必要。

起動役はリポジトリの `telegram-desk-runner/VERSION.json` に従い、配布ファイルを `~/.claude/telegram-desk-runner/app/` にコピーして照合し、そこで `runner/run.mjs` を実行する。状態は `app/.desk-runner/` に残る。

公開設定は `pcs` だけ。鍵（`RUNNER_SECRET`）と窓口のURL（`WORKER_URL`）は keyserve が `~/.claude/telegram-desk-runner.env` で配布する。
閲覧者のメールアドレス（`DRIVE_VIEWER_EMAIL`）と共有フォルダのID（`RUNNER_SHARE_FOLDER_ID`）は、このファイルに値がある場合だけ作業役に渡す。

## 常駐中の確認と停止

起動役は5分ごとの確認で `~/.claude/telegram-desk-runner/runner.lock` の更新時刻を進める。別の起動役は、持ち主の PID が消えているか、最終更新から20分を超えていればロックを引き取り、ログに1行記録する。持ち主が有効で配布版と実行版が違う場合は、同じフォルダの `runner.poke` に書き込んで早めの確認を促す。通知を受け取れなくても定期確認は続く。

止めるには `pcs` から担当PCを外す。同期後、常駐中の起動役が作業終了を確認して停止し、次の converge でタスクが無効になる。新版への入れ替えと停止は、作業役に `conhost.exe` 以外の子プロセスがある間は見送る。初回と以降1時間ごとに、見送り開始からの経過分数を記録する。

## うまく動かないときに見る所

Telegram の受付に「PCの状態」と送ると、各PCの作業役の状態が分かる。担当PCでは `~/.claude/telegram-desk-runner/run.log`（前世代は `run.log.1`）を確認する。

| ログの文 | 確認すること |
| --- | --- |
| 鍵がまだ届いていません | keyserve からの配布状況と鍵ファイルの有無 |
| 窓口のURLがまだ届いていません | keyserve の配布状況と、`WORKER_URL` が `https://` で始まり `/api/worker` で終わるか |
| Node.js 24.2 以上（または 22.18 以上の 22 系）が必要です | タスクが使う Node.js の版 |
| claude.exe が見つかりません | `~/.local/bin` または PATH にあるか |
| SHA-256 が一致しません | 配布ファイルと `VERSION.json` が同じ版に同期されているか |
