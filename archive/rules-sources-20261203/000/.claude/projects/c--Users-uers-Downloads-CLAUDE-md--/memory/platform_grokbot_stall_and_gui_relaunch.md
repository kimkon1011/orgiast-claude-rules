---
name: platform-grokbot-stall-and-gui-relaunch
description: Grok Bot が無反応になった時の診断ファイルと、GUI アプリを Claude 側から再起動する唯一効いた方法（explorer.exe 経由）
metadata: 
  node_type: memory
  type: reference
  originSessionId: 3b0d73a4-dc0d-4c31-a10c-9cdf418243fe
  modified: 2026-09-30T11:27:18.703Z
---

Grok Bot（Electron 製デスクトップアプリ / `C:\Program Files\Grok Bot\Grok Bot.exe` / userData = `%APPDATA%\Grok Bot`）が
「ブラウザで承諾中です」等で無反応になった時、**kim の使い方ではなくクライアント↔ゲートウェイの送信ストリーム断**であることが多い。

## 診断（全部ローカルファイルで判定できる。user への質問不要）
- `%APPDATA%\Grok Bot\sand-client-persistence\*.blob` はファイル名が **base32(RFC4648 小文字)** のキー名。デコードすると中身がわかる
  - `…send-journal` … 送信キュー。`"phase":"accepted-awaiting-echo"` + `failedAtMs` があれば**その発言はエージェントに届いていない**（実測: 約121秒でタイムアウト）
  - `…transcript.replicas.<agentId>` … 会話本体。mtime が伸びていなければエージェント側は無音
  - `…roster.last-roster` … 各 Bot の `lastEntry` / `awaitingUserResponse`
- `%APPDATA%\Grok Bot\desktop-status.json` に `pid` / `appVersion` / `signedIn`
- アプリのプロセスが生きていても（statsig 等は毎分更新される）send-journal だけ死ぬので、**プロセス生存＝正常ではない**
- 下書きは send-journal の `draftRecovery` に残るので、再起動で消えない

## Bot 一覧は `roster.last-roster` で読める（2026-09-18 実測・user に聞かずに現在地が分かる）
`…roster.last-roster` を復号すると **Bot ごとの name / title / description / createdAt / lastEntry / awaitingUserResponse** がそのまま入っている。
これで「Bot を作ったか」「どの Bot が何待ちで止まっているか」を**ローカルファイルだけで判定できる**（実例: 2体作成済み・うち1体が `awaitingUserResponse` で約3時間停止、もう1体は name 以外すべて空＝未使用）。
- `…selection.last-agent` = 最後に選んでいた Bot、`…send-journal` の `records: []` = 送信詰まりなし
- transcript 本体（`…transcript.replicas.<agentId>`）を読もうとすると **classifier が Credential Exploration で拒否**する。roster で足りるので深追いしない
- **CLI は無い**（`app.asar` に bin エントリなし・`grok-bot` コマンド無し）。**Bot 作成とスキル保存は GUI のみ**＝Claude が代行できない唯一の工程。手渡し前提で設計する

## 直し方 = アプリ再起動。ただし起動方法に罠あり（2026-09-17 実測）
`Stop-Process` での終了は効く。しかし **`Start-Process 'C:\Program Files\Grok Bot\Grok Bot.exe'` は即 exit code 0 で死ぬ**（
`-WorkingDirectory` 指定・`-RedirectStandardOutput` なしでも同じ。SingletonLock は残っていない。セッションは console/ID 1 で kim と同一）。

効いたのはこれだけ:

    explorer.exe "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Grok Bot.lnk"

→ 20秒後に子プロセス 9 個、`desktop-status.json` の pid 更新、transcript replica の再書き込みを read-back で確認。
**他の Electron GUI アプリを Claude 側から起動する時も、まず explorer.exe + .lnk を試すこと。**

## 残る限界
再起動後、止まっていた依頼を再開させる**発言の投稿だけは GUI 入力なので Claude からは打てない**。
kim にチャット欄へ一言送ってもらう必要がある（失敗した2通は届いていないので再送が要る）。
関連: [[feedback-max-automation-minimum-handoff]] [[feedback-never-handoff-doable-work]] [[platform-cmd-utf8-japanese-echo-breaks]]

## 追記 2026-09-30: 無応答の別原因 = 作業環境のない Bot 宛て
roster の `path` が空の Bot（例: 「New Bot」bbf4d663）は作業環境が割り当てられておらず、永久に返信しない。これをメンバーにしたグループ（`isGroup:true`）に送っても、send-journal は空のまま応答がない。
単独で新規作成した Bot（例: 0円物件）は path があり正常に動く。案内: 汎用の依頼は「Grok Bot」へ、テーマ別なら単独の新規 Bot で可、「New Bot」とグループは使わない。

## 追記 2026-09-29: Grok Bot は**この実機**を操作する。完了報告は read-back されていない
- 9/17 に `/home/box/sand-data/...` というパスを見て「Bot は遠隔サンドボックスで動く」と判断したのは**誤り**。
  実機（DESKTOP-2D0R4LI / uers）で PowerShell を実行し、フォルダ作成・1563件の移動・**タスクスケジューラへの永続化**まで行っていた（実測確認済み）。
  §1.18.2 の「ブラウザ実操作の消し先」より権限が広い。Bot に任せる範囲は実機前提で判断する。
- **Grok Bot が書いた .ps1 は BOM なし UTF-8**。Windows PowerShell 5.1 は BOM が無いと CP932 で読むため
  日本語リテラル（`'旧'` → `'譌ｧ'`）で文字列が閉じず **構文解析の時点で落ちる**（`The string is missing the terminator: '.`）。
  タスクは exit 1 を返すだけなので**静かに11日間1件も動かなかった**（`LastTaskResult=1` / 移動先の最新ファイルが初日で止まっていたので露見）。
- 対策: 日本語を含む .ps1 は **UTF8Encoding($true) で BOM 付き**保存 + パスは `[char]0x65E7` 等コードポイントで組む。
  `[System.Management.Automation.Language.Parser]::ParseFile` で解析だけ先に検証できる（実行せず判定可）。
- **教訓: Bot の「〜も入れました」は動作確認込みではない。** 作った自動化は必ず
  `Get-ScheduledTaskInfo` の `LastTaskResult=0` と成果物の実体で read-back する。
関連: [[feedback-verify-with-readback-not-exit0]]
