---
name: mobile-sessions-vscode-tabs
description: "kim の「スマホ用セッション」= VSCode の Claude Code タブ(スマホ用セッション1..3)を orgiast.next-session 拡張が自動補充する仕組み。--bg/ターミナル経路は却下済み。PR #338 と残課題(起動直後の再試行)"
metadata: 
  node_type: memory
  type: project
  originSessionId: 35f2b631-ddf4-4f1c-a3ff-036c13acada8
  modified: 2026-11-01T12:04:15.711Z
---

「スマホ用セッション」は **VSCode の公式 Claude Code 拡張タブ**（ラベル `スマホ用セッション1..3`）として常時 3 つ待機させる。kim はスマホの Remote Control から話しかけ、PC では VSCode のタブで会話を見る（2026-09-10 決定）。

**Why:** `claude --bg --remote-control` や Windows Terminal 起動は「PC の VSCode で会話が見えない」ため kim が却下。`claude agents` の name は拡張タブの改名を反映しないので、タブ名の検証は拡張の Output ログで行う。

**How to apply:**
- 実装: [[orgiast-claude-rules]] `packages/vscode-next-session`（v0.3.0、PR #338 feat/mobile-sessions）。設定 `orgiast.nextSession.mobileTabs: 3` を `%APPDATA%\Code\User\settings.json` に投入済み。手動補充は `node tools/mobile-sessions.mjs --count 3`（URI `vscode://orgiast.next-session/mobile?count=3&name=…`）。
- 補充は `claude-vscode.newConversation` → `claude-vscode.renameSessionTab(<名前>)`（v2.1.263 で第1引数に名前を受けることを実体確認）。既存の同接頭辞タブは再利用し増殖しない。
- **`claude-vscode.newConversation` は Claude Code の webview タブが 1 つも無いウィンドウでは何もしない**（0.3.1 で 12 回再試行しても 0 タブ、08:56 実測。タブが 1 つでもあれば 0.25〜2 秒で成功）。「起動直後は準備待ち」ではなく「パネル未表示」が真因。0.3.2 でタブ 0 のときは先に `claude-vscode.editor.openLast`（"Claude Code: Open"、preferredLocation=panel に従う）で 1 つ開いてから改名・`newConversation` する。**0.3.2 はこの PC に導入済みで、タブ 0 の新規ウィンドウから 23 秒で 3 タブ作成・改名を実機確認**（2026-09-10 09:04、PR #338 に 3 コミット: 6b84d3b / 54f3039 / 4bcab79）。他 PC は `next-session-launch.mjs --target vscode-ext` が旧版検出→自動更新する。
- kim の日常では前回のタブが復元されるので旧版でも動くが、全タブを閉じて終了した翌朝は 0.3.2 が無いと補充されない。
- **kim の窓の拡張ホストは 9/7 から一度も再読み込みされていなかった**（実行中 0.1.1、ディスク 0.3.2）。夜間 reload (tools/nightly-reload-vscode.ps1, 04:40〜06:00 20 分刻み) は SendKeys の前面化失敗と「全 jsonl の 15 分更新」busy 判定で 3 日連続 SKIP。2026-09-10 に Codex で改修: busy 判定を `claude agents --json` の interactive セッション限定に、SendKeys を廃止して WM_CLOSE→全 Code 終了→`code.cmd` 再起動（restoreWindows=all で復元）に、拡張更新待ち(ディスク版>有効化マーカー)でも実行。kim は「毎晩作られる」運用を選択（日中の手動 reload は却下）。**実績（2026-09-17 確認）**: 9/15・9/16・9/17 と 3 夜連続で `RELOADED: 再起動を実行（Restart` → 翌朝 `existing=0` から 3 タブ作成（1〜45 秒）。拡張は 0.3.3 に更新済み（有効化マーカー）。9/14 は 04:40〜06:00 全回 busy（VSCode 内セッション稼働）で見送り＝その朝は補充なし。これが連続するなら時間帯拡大か補充の別タスク化を検討。確認方法: `~/.claude/nightly-reload-vscode.log` と `%APPDATA%\Code\logs\<日付>\window1\exthost\output_logging_*\*Orgiast Next Session.log`。
- 補充 URI (`mobile-sessions.mjs`) は **最後にフォーカスした VSCode 窓**に届く。検証用の別窓を開いたまま撃つとそちらに作られ、kim の窓には出ない（08:30 の失敗）。
- 使ったタブはラベルが残る限り「既存」と数えるので、相談を終えたタブは閉じれば次回起動で補充される。
- 検証手順は [[vscode-extension-verify-via-output-logs]] を参照。

## 2026-10-23: 定期リフレッシュは廃止（作業中のスマホ会話タブを閉じていた）→ [[vscode-hidden-session-restore]]

## 2026-09-24 追記: 残っていたのは「名前」だけ

- 待機タブの作成も Remote Control 接続も**動いている**（9/22・9/23 のタブ作成ログ、9/24 19:15 の `bridge:sdk State change: connected` で確認）。
- 残る問題は、スマホ一覧での**待機セッションの名前が自動名**（`desktop-<hostname>-<単語>-<単語>`）で、どれが待機枠か kim が見分けられないこと。タブ名（`renameSessionTab`）はスマホ側の名前に反映されない。
- 正式な手段: `claude remote-control` の `--remote-control-session-name-prefix`（env `CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX`、既定は hostname）。`--name` は 1 セッション指定用。
- **2026-09-24 に適用**: `%APPDATA%\Code\User\settings.json` の `claudeCode.environmentVariables` に
  `CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX = "スマホ用セッション"` を追加（バックアップ `settings.bak-rcprefix-20260924100032.json`）。
  接頭辞は**まだ発言していないセッションにだけ出る**ので、kim が使ったセッションは従来どおり会話内容の見出しになる。
- **未確認**: 実際にスマホ一覧へ反映されるか。一覧の更新が遅いため当日は判定できなかった。次セッションで新規待機セッションの表示名を確認すること。
- RC の生死判定を `ListAgents` の offline 表示でやってはいけない → [[feedback-rc-offline-rows-are-stale]]

## 2026-10-10 追記: 「使っても次が立たない」の真因は 2 つ（kim 依頼「毎回一つは空きを、使ったら次が立っていて」）

- **真因1: 有効 target が 1 に落ちていた**。0.3.x で目標数の正本が `~/.claude/mobile-sessions.json` に移り、VSCode 設定 `orgiast.nextSession.mobileTabs: 3` は「0 なら無効」判定にしか使われない。json が無く既定 1 → waiting が 2〜4 で推移する限り何も補充しない（ログ 4.6 万行は全部 `waiting=2..4 target=1`）。2026-10-10 に `{"count":3}` を作成。
- **真因2: 日中は `claude-vscode.newConversation` が新タブを作らない**。稼働中ウィンドウに `mobile?count=4` を送っても waiting=3 のまま、`claude agents --json` の interactive も増えず（起動直後の 0→3 作成は成功実績あり）。さらに `open()` は 1 回失敗すると `pendingTabCount` が残って再試行しないジャム。
- **日中に空タブを作れる手段は公式 URI**: `code.cmd --open-url vscode://Anthropic.claude-code/open` で waiting 3→4 を実測（2026-10-10 14:55、新 interactive セッション `claude-md-8b` が登録）。今日はこれで 4 本待機にした。
- **修正 v0.3.5 = PR #697（2026-10-10 15:04 マージ済み、merge commit 17e4727）**（kimkon1011/orgiast-claude-rules、Sonnet 実装・Codex は 10/14 までクールダウン）: ジャム解消（30 秒後再試行・連続 5 失敗で 10 分休止・1 時間 20 回上限）、作成手段の多段化（newConversation → editor.open → `vscode.env.openExternal` の公式 URI、成功手段を記憶）、目標数の決定順 env→`mobile-sessions.json`→VSCode 設定→1、Output ログは変化時と試行時だけ ISO 時刻付き。VSIX 0.3.5 はディスク導入済み（有効化は夜間 reload）。**翌朝の確認**: Output ログに `mobile open method=… ok=true` が出ること、`mobile-sessions.mjs --dry-run` で waiting ≥ target=3。
- **v0.3.6 = PR #714「定期リフレッシュ」（2026-10-10 22:47 マージ済み・VSIX 導入済み・有効化は夜間 reload。pr-merge.mjs は cwd が git リポでないと gh が落ち、feat ブランチ上の clone では --delete-branch の checkout で 60 秒タイムアウトする → clone を main にしてから `--repo <clone>` で通った）**（kim 2026-10-10 夕「スマホ一覧で待機が下に沈んで見えない。定期的に活性化して上に出して」）: 発言させると消費してしまうので、**最古の待機タブを 1 時間に 1 本閉じて作り直す**（新セッション登録で一覧の上に出る想定。並び順は未確認）。設定 `mobileRefreshMinutes`（既定 60）/`mobileRefreshHours`（既定 06-24）、json の `refreshMinutes`/`refreshHours`、即時は `mobile-sessions.mjs --refresh`（URI `/mobile?refresh=1`。**URI を直接撃つときは count も付ける**、無いと target が 1 に下がる）。不足中・出現 10 分未満・アクティブタブは対象外。ログ `mobile refresh closed=…`、state に `lastRefreshAt`。
- **RC 名の接頭辞は効いていない**: 9/24 に入れた `claudeCode.environmentVariables` の `CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX` は、公式拡張ログに 0 件、スマホ側一覧も `desktop-2d0r4li-<単語>-<単語>` のまま（10/10 ListAgents）。拡張のブリッジは CLI の接頭辞を見ない。待機枠の見分け方は当面「`desktop-2d0r4li-…` 名でオンラインのもの」。未解決。
- 検証コマンドが lane-guard hook に止まるときは、実機テストも含めて codex-do の指示ファイルに書いて実行させる（Bash/PowerShell 直叩きはターン内 8 回程度で遮断、サブエージェントも同じ）。

## 2026-10-12 追記: RC 名の接頭辞は「OS ユーザー環境変数」で配るのが正解（PR #732）

- **なぜ VSCode 設定では効かないか（実測で確定）**: 拡張の設定 `claudeCode.environmentVariables` は
  2026-10-02 から存在し、拡張ホスト Code.exe も 2026-10-11 04:46 に再起動済み（＝ロード済み）なのに
  スマホの RC 名は hostname 由来のまま。公式拡張はこの設定を **webview ブリッジの spawn には渡していない**
  （拡張が自分で作る「ターミナル」の env には入る）。
- **CLI は拡張ホストの子**（実測: `claude.exe` pid 43524 の親 = `Code.exe` pid 50240）。公式拡張の spawn は
  `env: {...process.env, ...}` を使う。→ **Code.exe の環境に入れておけば届く**。
- **配り方**: `setup --converge` の `mobile-standby` に `convergeRcNamePrefix`（PR #732）。
  `[Environment]::SetEnvironmentVariable('CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX','待機','User')` を冪等に実行。
  反映は **次回の VS Code 再起動**から（既存 Code.exe には効かない）。戻し方は同変数を $null で消す 1 行。
- **罠（再発防止・必須）**: `powershell.exe`(5.1) の stdout はコンソールのコードページ依存。Node で
  `execFileSync(..., {encoding:'utf8'})` すると `待機` が `�ҋ@` になり、**「既に同じ値」判定が常に外れて毎回書き込む**。
  日本語を PowerShell から受け取るときは `[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(...))` にして
  Node 側で Base64 デコードする。**単体テストは PowerShell をスタブするので気付けない＝実機呼び出しまでやる**。
- 検証は `Start-Process node -UseNewEnvironment`（レジストリから新しい環境ブロックを作る＝新規 Code.exe と同じ条件）で行う。
- スマホ一覧の表示名が `待機-<単語>-<単語>` になったかは未確認（kim の画面 or 翌セッション）。

## 2026-10-12 追記2: **接頭辞は日本語だと無効**（CLI が ASCII スラグ化する）＝PR #732 の目的は原理的に未達

- 拡張 `anthropic.claude-code-2.1.296` 同梱の CLI 実体 `resources/native-binary/claude.exe` 内（bridge REPL 経路、
  これが VS Code セッションの名前を作る）:
  ```js
  function FNe(){let e=process.env.CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX||n();return t(e)||"remote-control"}
  function t(e){return e.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")}
  // 使用: oe=`${FNe()}-${D7()}`
  ```
  `t("待機")` は `[a-z0-9]` を1文字も含まないため **`""` → フォールバック `"remote-control"`**。
  PATH の `~/.local/bin/claude.exe`(2.1.284) にも同一実装（関数名 `jCe`）。**「待機」を入れても再起動後に
  スマホへ出るのは `remote-control-<乱数>`**。日本語の接頭辞は原理的に不可（ASCII のみ有効）。
- **副作用**: env は User スコープ＝Code.exe 配下の**全** claude セッションに伝播するので、再起動後は
  待機タブに限らず全 RC 名が一律 `remote-control-<乱数>` になる（従来は一律 `desktop-2d0r4li-<乱数>`）。
  待機タブ「だけ」に別名を付けることはできない（公式拡張の spawn 引数が固定）。
- **How to apply**: RC 名で待機を見分ける案は諦め、B案（定期リフレッシュで最古の待機タブを作り直して
  一覧の上に出す＝v0.3.6、`mobileRefreshMinutes`=60／既定 06-24）で運用する。env を残すと全件が
  `remote-control-` になり紛らわしいので、`[Environment]::SetEnvironmentVariable('CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX',$null,'User')`
  で消すのが推奨。実測: `~/.claude/sessions/*.json` の `name`/`nameSource` を見れば名前の実体が分かる
  （2026-10-12 02:2x 時点で 7 件すべて `derived`・`待機` 始まりは 0 件）。
## 2026-11-01: スマホ一覧で「どのPCか」を PC番号で表示（kim 指示・全PC、PR #1379 マージ 2a19235）

- スマホ Code 一覧のサブタイトルは `Remote control`（tags に config:no-git-repo）か `repo · branch` で固定。`GET /v1/code/sessions` に hostname 欄は無く変更不可。→ **タイトル頭に `018｜`** を付ける方式にした。
- `tools/lib/pc-number.mjs`（hostname→fleet-pc-map.json の `作業用NNN`、env `ORGIAST_PC_NUMBER` で上書き、kim-PC は空）。`session-wait-title.mjs` が `018｜【期限】名前` の custom-title（source=orgiast-auto）を書き、後から来た ai-title に追従。`mobile-standby` の RC 接頭辞を PC番号に（待機名 `018-xxx-yyy`、VS Code 再起動後）。
- 番号が引けない PC: 増田MacBookAir・作業用999（fleet-pc-map に hostname 無し）。足すなら fleet-pc-map に hostname を追記するか env。

- **検証手順（次セッション）**: 夜間 reload（04:40〜06:00）後に `~/.claude/sessions/*.json` を走査し、
  `FNe()` の結果がどう出るか＋kim の画面で確認する。関連 [[feedback-external-state-evidence-expires-across-sessions]]。
