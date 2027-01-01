# Orgiast Next Session

`vscode://orgiast.next-session/start` を受け取り、VS Code の統合ターミナルで Claude CLI を起動する極小拡張です。公式 Claude Code 拡張の URI は初期プロンプトを入力欄へ置くだけで送信しないため、次セッションを操作ゼロで開始する用途に使います。

## インストール

```sh
code --install-extension orgiast-next-session-0.4.7.vsix --force
```

通常は fleet converge の `mobile-standby`（`tools/mobile-standby.mjs`）が同梱 VSIX の最新版を自動インストールします。`tools/next-session-launch.mjs --target vscode-ext` も同じ版比較で導入・更新します。

導入済みの版が同梱 VSIX より古い場合も、自動的に `--force` 更新します。

## 固定セッション（0.4.7）

`~/.claude/pinned-sessions.json` に次の形式で登録します。

```json
{"version":1,"sessions":[{"sessionId":"対象のセッションID","cwd":"C:/work/project","title":"固定の作業"}]}
```

起動時にワークスペース内の固定セッションを復元し、Remote Control 接続後に一度だけ前面に出します。接続済みなら前面表示だけを行います。worktree 専用ウィンドウは対象外です。`mobileTabs=0` でも動きます。
プロセスが現れるまで150秒間隔で最大4回再送し、接続を含めて最長15分待ちます。結果は出力欄と `~/.claude/logs/pinned-restore.log` に残ります。固定中は自動整理で閉じません。

## スマホ Remote Control 用タブ

既定の待機数は3本です。最初のプロンプトによりタブの自然なタイトルが変わると、次の空タブを補充します。閉じた場合も補充します。使用中のタブや既存の余剰タブは閉じません。余剰がある間は追加を停止するため、起動済みの余剰分を削除せずに運用できます。

待機数の決定順は、環境変数 `CLAUDE_MOBILE_STANDBY` → `~/.claude/mobile-sessions.json` の `{"count": 3}` → VS Code 設定 `orgiast.nextSession.mobileTabs` → 3 です（1〜10本）。`mobileTabs=0` は起動時の補充を無効化する既存の設定として残します。

タブの作成は `externalUri`（`vscode.env.openExternal`）だけを使います。実行後に Claude タブが減少したら、その拡張ホストが終了するまで補充を停止します。失敗しても `pendingTabCount` で止まらず、失敗から30秒で再試行し、連続5回失敗で10分休止、1時間あたり最大20回までです。Output「Orgiast Next Session」には、値が変わったときと作成を試したときだけ、ISO時刻・手段名・前後のタブ総数・新しく増えたタブのラベルを出力します（状態ファイルは従来どおり5秒ごとに更新）。

`node tools/mobile-sessions.mjs --count 1` でも URI 経由で補充できます。`--name` は呼出元との互換性のため受け付けますが、タブの改名はしません。公式拡張2.1.278では改名コマンドが入力ダイアログを開き、固定タイトルは使用開始の検出も妨げるためです。待機判定は公式拡張の空セッション名 `Claude Code` に基づきます。待機タブに手動で固定名を付けないでください。旧版が改名済みのタブの未使用判定はできません。

URI、起動時、タブ変更、5秒ごとの補充は同じ処理で直列化します。ウィンドウ間はループバックの39741番ポートを排他制御に使い、1つのウィンドウだけが補充します。ポートの取得に失敗した側は起動しません。起動したタブを確認できない間は追加コマンドを送らず、遅延による重複も防ぎます。

`node tools/mobile-sessions.mjs --dry-run` は状態ファイル（拡張が5秒ごとに更新）から「現在の待機数 / 目標 / 起動する本数」を表示します。起動・設定変更はしません。30秒以上古い状態、未導入・停止中の拡張は `不明` と表示し、0本と誤認しません。WSLからWindows側を確認するときは `ORGIAST_HOME=/mnt/c/Users/uers` を指定します。

### 定期リフレッシュ

スマホの Claude Code（Remote Control）一覧は新しい順に並ぶため、何時間も前に作った待機タブは下に沈んで見つかりません。待機セッションに発言させると消費してしまうので、代わりに**古い待機タブ（ラベル `Claude Code`）を 1 本閉じ、補充で新しい待機タブを作り直します**（新セッションとして登録され直し、一覧の上に出ます）。

- 条件（ownership を持つウィンドウだけ、1 分ごとに判定）: 有効、時間帯内、前回から間隔以上、待機タブが目標数以上（不足中は補充を優先して何もしません）。
- 対象は、この拡張ホストが開いて所有記録に残っており、ラベルが `Claude Code` のままの待機タブのうち最古の 1 本です。古さは拡張が記録したタブ出現時刻（起動時に既存タブは起動時刻）で判定し、出現から 10 分未満のタブと、いま開いている（アクティブな）タブは対象外です。
- 実行時は Output に `mobile refresh closed=<ラベル> age=<分> waitingBefore=<本数>` を出し、状態ファイルへ `lastRefreshAt` を保存します。`node tools/mobile-sessions.mjs --dry-run` が「最終リフレッシュ」を表示します。
- 即時実行: `node tools/mobile-sessions.mjs --refresh`（`--count` と併用可、URI は `/mobile?refresh=1`）。時間帯・間隔の条件は無視しますが、10 分未満除外と不足中の除外は維持します。

設定キー（決定順: 環境変数 → `~/.claude/mobile-sessions.json` → VS Code 設定 → 既定）:

| 項目 | 環境変数 | JSON キー | VS Code 設定 | 既定 |
|---|---|---|---|---|
| 間隔（分、0 で無効） | `CLAUDE_MOBILE_REFRESH_MINUTES` | `refreshMinutes` | `orgiast.nextSession.mobileRefreshMinutes` | 60 |
| 時間帯（ローカル時刻、終了は排他） | `CLAUDE_MOBILE_REFRESH_HOURS` | `refreshHours` | `orgiast.nextSession.mobileRefreshHours` | `06-24` |

副作用: 閉じた古い待機セッションの行は、スマホ一覧に offline として残ります（セッション自体は未使用のため実害はありません）。

この変更はタブの補充を担当します。別の `claude-mobile` サーバーやスケジュールタスクを停止・変更しません。実機の補充・定期リフレッシュには同梱0.3.9 VSIXの導入が必要です。

URI は外部プロセスやブラウザからも開けるため、`claude` パラメータは実在する絶対パスかつファイル名が `claude` / `claude.exe` の場合だけ実行します。

## 0.4.6
VS Code の `claudeCode.environmentVariables` と拡張ホストの環境変数から `CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX` を読み取り、既定の「スマホ用セッション」「待機」と合わせて待機タブの自動タイトルを判定する。拡張の起動時と `claudeCode` の設定変更時に接頭辞の一覧を更新する。

## 0.4.5
空の Remote Control 予備は 3 本まで。それを超える空の予備は、補充の前に古いものから `close-session.mjs --session <id> --no-launch` で閉じる。会話があるセッションと、オーナーの返事待ち（台帳 status が waiting_user）は閉じない。自動補充の目標も 3 本を超えない。

## 0.4.4
空の待機タブが間引かれない問題を修正。transcript 未作成は発言なしと判定し、ID 不明の待機タブも10分経過後に対象とする（発言なし確定を優先し、会話あり・アクティブ・目標本数を保護）。

## 0.4.2
所有記録未指定時の閉鎖を禁止し、余剰間引きを1回1本に制限。タブ減少時の停止と所有タブ限定を回帰テストで検証。
補充に `externalUri`（`vscode://Anthropic.claude-code/open`）だけを使う。`editorOpen`／`newConversation` は**作業中のセッションタブを閉じる危険があるため補充経路から完全に除外**（2026-11-13 実害: 待機タブ補充が 19→0 タブにし全セッション切断）。加えて、どの方式でもタブ総数が減ったらその exthost の生存中は補充を停止する安全装置を追加。リフレッシュ・間引きはこの拡張が開いたタブだけを閉じ、自分で開いていない `Claude Code` ラベルのタブは絶対に閉じない。間引きは 1 回 1 本まで。

## 0.3.10
VS Code 再起動時に「アーカイブ済み・クローズ済み」の Claude Code タブが大量復元される問題を修正します。起動 15 秒後・5 分ごとに VS Code 状態 DB を読み取り、アーカイブ（`hiddenSessionIds`）またはクローズ（`closed-sessions.json`）のセッション ID を持つ Claude タブを自動で閉じます。アクティブ・ピン留め・未保存タブは絶対に閉じません。設定 `orgiast.nextSession.closeArchivedTabs`（既定 true）で無効化できます。VS Code 内蔵 Node に sqlite が無い前提で外部 `node` プロセス経由で DB を読みます。

## アンインストール

```sh
code --uninstall-extension orgiast.next-session
```

## 0.3.8
スマホでのアーカイブ後に題名が消えたタブを、元の題名・10分以内のアーカイブ台帳・現在のラベルで照合し、一意の場合だけ閉じます。30秒ごと、最大10分再照合し、曖昧な場合は Output に理由を残します。同期ツールは ORGIAST_NIGHTLY_REPO / ORGIAST_REPO、同期先 ~/.claude/nightly-repo、標準リポジトリの順で探索します。移動後の台帳にも title と archivedAt を保持します。

配布は既存のリポジトリ同期 → `mobile-standby` converge → 最新版 VSIX の `code --install-extension --force` → 次の VSCode 拡張ホスト再起動で有効化、の順です。この機能からウィンドウの再読み込みは行いません。

## 0.3.9
git worktree フォルダで開かれた VS Code ウィンドウが待機タブのリースを取得・補充しないようにし、起動時・定期処理で未使用の待機タブだけを閉じて通常ウィンドウへ委譲します（会話中タブは保持）。また PC 再起動後の再接続（reopen-lost-sessions）では worktree パスで新規 VS Code ウィンドウが開かないよう制御します。

### セッションの再オープン

`vscode://orgiast.next-session/reopen?session=<ID>` は、保存済みセッション ID と一意なタイトルなどで対象の Claude Code タブを照合し、対象があれば閉じてから公式拡張のセッション URI を開きます。対象が見つからない場合は公式 URI のみを開きます。
