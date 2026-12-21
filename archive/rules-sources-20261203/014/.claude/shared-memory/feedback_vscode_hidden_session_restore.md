---
name: vscode-hidden-session-restore
description: VSCode拡張のセッション削除は hiddenSessionIds 非表示のみ。lost update で勝手に復活する→ purge-hidden-sessions.py で実体退避（恒久削除）。誤削除の復活は「jsonl を新uuidに複製」
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a40cd0e8-28f1-407f-8d0b-f7536041b56c
  modified: 2026-10-23T04:05:53.847Z
---

**⚠️ 「Clear を押してもセッションが消えない」の真因（2026-08-18 実測確定・まずここを疑う）: `/clear` は削除コマンドではない。** `/clear` は「会話コンテキストをリセットして新しいセッションを始める」機能で、履歴一覧からは何も消えない。むしろ **押すたびに `/clear` の記録だけを持つ空セッション（7.4KB / 7行 / `<command-name>/clear`）が一覧に 1 件増える**（実測: 20:37 と 20:38 に fe3c0d18 と 719ee4c1 が生成、両方サイズ完全一致）。一覧から消したいなら**各セッションのゴミ箱アイコン**（= hidden 化、下記）。この時点では headless 量産（下記）でも lost update（下記）でもなかったので、3 系統目の原因として最初に確認する。判別: 該当 jsonl が数 KB で `entrypoint=claude-vscode` かつ user メッセージが `<command-name>/clear` だけ。
**恒久対策（実装済み）**: `~/.claude/purge-hidden-sessions.py` に `is_empty_session()` と 退避パス (3) を追加（`EMPTY_DEST_TAG="_empty"`）。実発言 0 かつ assistant 応答 0 のものだけを `_deleted-backup/_empty/` へ退避（`<local-command-caveat>`/`<command-name>`/`<command-message>` は発言に数えない、200KB 超は読まない、既存の `SKIP_RECENT_SEC=600` で稼働中セッションは保護）。実測 6 件検出・実作業セッション 48 件の誤検出 0。→ 以後 kim が `/clear` を押しても空セッションは自動で一覧から消える（手作業ゼロ）。
**スクリプトを直したら常駐ウォッチャーの再起動が必須**（Python は起動時のコードを保持するのでファイル更新だけでは反映されない）: `hidden-sessions-watcher.heartbeat` の PID を `Stop-Process` → heartbeat ファイルを削除（mtime が 90 秒 stale になるまで再 spawn がスキップされるため）→ `python purge-hidden-sessions.py --start-watcher`。引数なし実行は 1 パスだけ走るワンショット。

**恒久対策v2（2026-08-20 kim「/clear しても一覧から消えない・押したか分からず何度も押す・効率が悪い」）**: 3点セットで解決済み。
1. **空スタブの退避を 10分 → 90秒**（`purge-hidden-sessions.py` に `EMPTY_SKIP_RECENT_SEC = 90`。headless/hidden の 600 秒は据え置き。実発言0・応答0のものだけ・実体は `_deleted-backup/_empty/` 保全）。スクリプト更新後は**ウォッチャー再起動が必須**（PID kill → heartbeat 削除 → `--start-watcher`）。実測: 19:50 の /clear スタブ2件を退避、稼働中セッションは無傷。
2. **/clear の可視化 = `~/.claude/hooks/clear-ack.mjs`**（SessionStart の **matcher=`clear`** で発火。この matcher は /clear 時のみ走る）。VSCode 拡張は hook の additionalContext を **UI に描画しない**（statusLine も schema にはあるが webview 側に実装なし＝表示されない / 2.1.237 の bundle を grep して確認）ので、**「Claude の最初の応答の1行目に `🧹 /clear 済み（HH:MM）` と出させる」のが唯一の可視化経路**。時刻は `~/.claude/last-clear.json` にも記録。
3. **/clear より Ctrl+N（新しい会話）を使う**。拡張コマンド `claude-vscode.newConversation` / 設定 `claudeCode.enableNewConversationShortcut`（**default false** → VSCode user settings で true にした）。画面が明示的に新会話へ切り替わるので二重押しが起きず、/clear のような「コマンド記録だけのスタブ」も残らない。一覧から**本当に消す**のは各行のゴミ箱アイコン（= hidden 化）だけで、/clear は削除機能ではない。


**恒久対策v3（2026-08-26 kim「そもそも `/session-close` したら `/clear` しなくて消えるようにしてほしい」）: `/session-close` = 一覧から自動で消える、に変えた。**
- **v2 が効かなかった真因**: 分岐(1)（台帳=ゴミ箱クリック済み）は `SKIP_RECENT_SEC=600` 固定で、分岐(2)(3) は `if sid in ledger: continue` で台帳 ID を除外していた。**つまり台帳に載った空スタブは 90 秒経路に一度も乗らず常に 10 分待ち**。しかも**タブを開いたままだと拡張が jsonl を触り続けて mtime が更新される**ため 600 秒を永久に超えず、ゴミ箱を押しても消えないまま残る（実測: 166〜207 バイトのスタブが4件、開いていた7タブ分が毎パス SKIP されていた）。→ 分岐(1) で `is_empty_session()` が真なら閾値を `EMPTY_SKIP_RECENT_SEC=90` に切替。非空の台帳 ID は 600 秒のまま。
- **新経路 (0) `closed-sessions.json`**: `/session-close` skill の最終ステップで `node ~/.claude/hooks/close-session.mjs` を実行 → 現在の sessionId を台帳に積む → ウォッチャーが **45秒(`CLOSED_SKIP_RECENT_SEC`)** で `_deleted-backup/_closed/` へ move → 一覧から消える。**`/clear` は不要**。退避に成功した ID は台帳から除く（`drop_closed()` は必ず読み直してから差し引く＝この仕組みの持病である lost update を避ける）。
- **sessionId をモデルへ渡す唯一の経路 = hook**: モデルは自分の session_id を持てないので、UserPromptSubmit hook `~/.claude/hooks/current-session.mjs` が `~/.claude/current-session.json` に `{sessionId,cwd,at}` を書き、`close-session.mjs` がそれを読む。同じファイルが `live_session_id()` として「稼働中セッションを誤退避しない」ガードにもなる（分岐(1)(2)(3)に適用。分岐(0)は user が明示的に閉じた宣言なので live でも退避する）。
- 検証は**偽 HOME を作って隔離テスト**する（`tempfile.mkdtemp` + `USERPROFILE` 差し替えで4種のセッションを仕込み、退避/非退避を assert）。実セッションで試すと壊した時に戻せない。

**v4（2026-08-26 同日・全PC配布まで完了）**: 上記 v3 は kim 機のみだったので `orgiast-claude-rules` へ移し
（PR #53 / #57）、**`tools/purge-hidden-sessions.py` が正本**になった（`~/.claude/` 側は孤児。凍結コピーは自己更新しない）。
配布は既存の `onboarding-sync` → `deploySkills` → `register-hooks --hooks-only` に載せただけ＝各PCは開くだけで反映。
- **`tools/session-list-tidy.mjs`（python ランチャー）を挟む**: `register-hooks` の存在チェックが `.mjs` 前提であることと、
  mac に `python` コマンドが無い（`python3`）ことの両方をここで吸収する。hook から python を直接叩かない。
- **`migrate()` は冪等にする**: 同じコマンドでも `changed` を増やす実装だと、差分ゼロでも settings.json が毎回書かれ
  `.bak` が全PCで日々積み上がる。「既に目的のコマンドなら書き換えない」が必須。
- **並行セッションの取り違え（実測で露見）**: `current-session.json` は単一のグローバルファイルで
  UserPromptSubmit hook が毎回上書きするため「最後に発言したセッション」しか残らない。kim は常時7タブ開いており、
  close 直前に別セッションが発言して ID が差し替わっていた。→ `~/.claude/current-sessions/<id>.json` に
  セッション別で記録し、live ガードも全件保護に変更。引数なし close は直近60秒に2件以上動いていれば
  **台帳に載せず exit 1 で停止**（誤って閉じるより止まる方が安全）。
- **モデルは自分の `session_id` を持てない**ので hook が渡す以外の経路が無い。ただし毎プロンプト stdout に出すと
  context 汚染とトークン増になるため、**`/session-close` 系のプロンプト時だけ**出す。
- 既知の軽微な癖: 閉じたセッションのタブを開いたままだと拡張が jsonl を再生成し、退避先に `.dup1` ができて
  一覧に一度だけ再出現しうる。実体は両方保全されるので実害なし。タブを閉じれば起きない。


VSCode の Claude Code 拡張でセッションをゴミ箱アイコンで削除しても jsonl 実体は消えず、`%APPDATA%\Code\User\globalStorage\state.vscdb` の key `Anthropic.claude-code` 内 `hiddenSessionIds` 配列に ID が追加されて一覧から隠されるだけ。

**Why:** kim が「セッションがなくなった」と復活依頼するパターンが再発している（バイオリン事件、2026-07-09 購買部アプリセッション）。jsonl が存在するのに picker に出ない時はほぼこれが原因。ファイル破損（壊れた画像 → [[broken-image-session-recovery]]）とは別系統。

**How to apply:** 復活方法は2つ。
1. **クローン方式（推奨・VSCode 起動中OK）**: `~\.claude\projects\<dir>\<old>.jsonl` を新 uuid 名で複製し、全行の旧 sessionId 文字列を新 uuid に置換（StreamReader/Writer で行毎 Replace）。`<old>\subagents\` フォルダも新 uuid フォルダにコピーし中身も置換。mtime が今になるので picker 最上部に出る。2026-07-09 実証: 1051行・subagent 6ファイルで成功。
2. **DB 直編集**: `~\.claude\restore-hidden-sessions.py`（引数=ID prefix）。ただし VSCode 全ウィンドウ終了必須（拡張のメモリ値で上書きされるため）。

診断手順: jsonl 実体の存在確認 → 全行 JSON valid 確認 → state.vscdb の hiddenSessionIds に ID があるか python+sqlite3 で確認。

注意: mtime bump だけでは復活しない（hidden 判定は ID ベース）。

---

**⚠️ 「消しても戻る」の真の主因は別（2026-07-13 確定）:** lost update ではなく、**headless `claude -p` が毎時新セッションを量産していた**。secretary-pc の自動化（[[project_secretary_pc]] / [[project_secretary_app]]）が `claude -p --dangerously-skip-permissions` を回すたびに新 UUID のセッションが `~/.claude/projects` に保存され、一覧に「あなたはオージャスト代表 kim の秘書。1 セッションで 3 フェーズ」「kim@orgiast.jp の Google カレンダー MCP」が積み上がる。kim が消しても 1 時間以内に次が湧くので「復活」に見えていた。過去2回はこの生成源に気づかず lost update 対策だけしていたので再発し続けた（誤診の教訓）。

**恒久対策:** headless 起動に **`--no-session-persistence`**（`--print` 専用フラグ、「セッションをディスクに保存せず一覧に出さない」。ツール実行・ファイル書き出しには無影響、対話セッションは `-p` を使わないので無関係）。修正済み4箇所（全 headless launcher。`--dangerously-skip-permissions` を grep すれば全数見つかる）:
- `~/Downloads/secretary-pc/scripts/inbox-fetch-wrapper.ps1`（秘書 inbox 収集・毎時）
- `~/Downloads/secretary-pc/scripts/inbox-learn-wrapper.ps1`
- `~/Downloads/secretary-pc/scripts/meal-search-wrapper.ps1`
- `~/.claude/hooks/secretary-pc-ensure-running.ps1`（カレンダー7日 refresh、SessionStart+UserPromptSubmit で発火）
既存の溜まった headless セッションは `~/.claude/projects/_deleted-backup/_headless/` へ退避済み（CLAUDE.md配布 23件 + 別 project dir 数件）。今後 headless launcher を追加するときは必ず `--no-session-persistence` を付ける。

**多層防御（仕組みで再発を止める）:** `purge-hidden-sessions.py` の常駐ウォッチャー（30秒毎）に**署名ベースの自動退避**を追加した（`HEADLESS_SIGS` = 秘書/カレンダーの先頭メッセージ）。フラグを付け忘れた・フラグ追加前に起動された headless セッションでも、10分経過後に自動で `_deleted-backup/_headless/` へ退避され一覧から消える。全 project dir 横断。kim 方針=「機能に必要なら実削除でなく非表示でOK」→ 実体は backup に保全（削除ではない）、job の記録（prompt/stdout/stderr/status）は `secretary-state/inbox-jobs/` に元から残るので監査・デバッグ可能。

---

**逆現象「削除したのに数日後に復活する」の真因（2026-07-10 特定）:** 拡張の `hideSession` は「配列を読む→push→全体を書き戻す」の read-modify-write。複数 VSCode ウィンドウを併用していると、古い配列をキャッシュしたウィンドウで別セッションを削除した瞬間に過去の削除分が上書きで消える（lost update）。jsonl 実体は残っているので一覧に復活する。Settings Sync は不使用（無関係）、setKeysForSync も無し。

**恒久削除（v2・2026-07-11）:** `~\.claude\purge-hidden-sessions.py`。v1（SessionStart 発火のみ）は発火間隔が最大9時間空き、観測前に lost update で消えた ID を取りこぼして再発した。v2 の二段構え:
1. **台帳** `~\.claude\hidden-sessions-ledger.json`: 一度でも hiddenSessionIds で観測した ID を永久記録し、以後は台帳ベースで退避（巻き戻り後も有効）。
2. **常駐ウォッチャー** `--watch`（30秒間隔、heartbeat=`hidden-sessions-watcher.heartbeat` に PID、90秒 stale 判定で単一インスタンス）。SessionStart + UserPromptSubmit の async hook が `--start-watcher` で死活保証（spawn は CREATE_BREAKAWAY_FROM_JOB で hook の job 巻き添え死を回避）。

退避先は `~\.claude\projects\_deleted-backup\<projdir>\`、ログは `purge-hidden-sessions.log`、直近10分更新の jsonl は skip（稼働中保護）。**復元は必ず新uuidクローン方式**（同一IDで戻すと台帳が再退避。やむを得ず同一IDなら先に `--forget <IDprefix>`）。それでも防げない残穴 = 削除直後30秒以内に別ウィンドウで削除して巻き戻った場合のみ（もう一度削除すれば台帳入りして根絶）。2026-07-10 に 40件、07-11 に 10件退避済み。

---

**`/session-close` したのに一覧から消えない（2026-08-28 解決・4回誤診）:** 症状は「閉じたのに『えらー』が一覧に残り続ける」。原因は2つ重なっていた。

1. **台帳から ID が消えていた** — `closed-sessions.json` は close-session.mjs（Node）と purge（Python）の両方が read-modify-write していて、複数セッションが同時に閉じると後勝ちで ID が落ちる（この件で実際に2回消失）。退避は「台帳に ID がある間」しか走らないので、消えた瞬間に放置される。**対策**: 両者に同じロック（`closed-sessions.json.lock` を `mkdir`/`os.mkdir` で排他取得、10秒で stale 奪取、3秒で諦めて続行）を入れ、ロック取得後に読み直してから書く。8並列クローズで 8/8 残存を実測（従来は欠落）。
2. **サイドバーの表示がファイル移動に追従しない** — ログ上は `MOVED[closed]` が2回出て jsonl は退避済みなのに、一覧の表示は更新されない。**`Developer: Reload Window` で消えた**。つまり退避は成功していて、見えていたのは古い描画。

**Why:** 4回連続で「消えます」と断言して外した。原因は**サイドバーを自分で観測できないのに、ファイルが動いたことだけを根拠に UI の結果を断定した**こと。ログ（`purge-hidden-sessions.log`）を先に読めば1回目で「移動は成功／画面が追いついていない」と切り分けられた。

**How to apply:** ①「消えない/表示されない」系は**まず該当ログを読む**（症状から想像した仮説を先に書かない）。②**自分が観測できない結果（画面表示・受信箱・相手の画面）は「〜したはず、見て教えてください」と書き、「〜しました/消えました」と断定しない**。③複数プロセスが同じ JSON 台帳を更新する設計を見たら、ロックの有無を必ず確認する（[[feedback_shared_config_merge]] と同型）。

**表示更新の自動化（2026-08-28）:** 再読み込みは日中にやると作業が止まるので深夜に自動化した。`~/.claude/tools/nightly-reload-vscode.ps1` を毎日 04:40（20分毎に 06:00 まで再試行、`ClaudeNightlyReloadVSCode`、wscript+run-hidden.vbs で窓なし）。VSCode に外部から再読み込みを命じる CLI は無いため、`keybindings.json` に `ctrl+alt+f12` = `workbench.action.reloadWindow` を登録し SendKeys でその**和音だけ**を送る（長い文字列を打たないので誤爆時の被害が無い）。中止条件4つ: ①VSCode の表示中ウィンドウが無い ②直近15分に更新された jsonl がある=作業中 ③前回の marker 以降に `MOVED` が無い=消すものが無い ④SendKeys 直前に VSCode が前面でない。03:20 の auto-session と重ならない時刻にした。手動は `-DryRun` で送信直前まで検証できる。

**「スマホで見えるセッションが PC の VSCode に無い」の真因（2026-10-23 確定・まずここを疑う）**: 非表示でも退避でもなく**名前の食い違い**。Remote Control の会話名（例「2026年10月の重大脆弱性への対応」）はサーバー側にしか無く、PC の transcript に custom-title/ai-title 行が無いと VSCode 一覧は**最初の発言**（「下記を対応して。…」）を名前にする→同じ名前で探せない。判別: jsonl 先頭行が `"type":"bridge-session"` で title 行が無い。サーバー名は `GET /v1/code/sessions/{bridgeSessionId}` の `response_shape.title`（[[reference-remote-session-archive-api]] のヘッダ）。**対策済み**: orgiast-claude-rules PR #1013 `tools/sync-remote-titles.mjs` が purge-sessions --hook から15分毎に custom-title 行を追記（mtime 維持・仮名 remote-control-* 除外）。初回 28件付与。同件では PC 側プロセスが高負荷（拡張ホスト無応答・PowerShell ETIMEDOUT 連発）で 10/22 15:00 に作業途中停止し、サーバーに `last_init_error: computer_unreachable` が残ってスマホはスピナーのままだった（別問題・未対策）。

**「作業中のスマホ会話が PC の VSCode から消える・途中で止まる」の真因（2026-10-23 12:01 確定・最優先で疑う）**: 自作拡張 orgiast.next-session の**待機タブ定期リフレッシュ（v0.3.6〜、毎時）が作業中のタブを閉じていた**。`isWaitingTab` = タブ名が `Claude Code` なだけで待機扱いだが、Remote Control から使った会話はタブ名が `Claude Code` のまま変わらない→最古の1本として閉じられ claude プロセスごと停止（スマホはスピナー＝`computer_unreachable`）。証拠: `%APPDATA%\Code\logs\<起動日>\window1\exthost\output_logging_*\4-Orgiast Next Session.log` の `mobile refresh closed=Claude Code` が停止時刻と一致（10/22 15:02 fa52dad7・10/23 12:01 285c0f30、累計96回）。jsonl は無傷・hidden でもない。**対策**: kim 機は VSCode 設定 `orgiast.nextSession.mobileRefreshMinutes: 0`（即時有効）、全PCは converge で VSCode 設定と `mobile-sessions.json` の refreshMinutes を 0 に保証（PR #1016 マージ済み 2a50524、拡張既定も 0）。注意: 拡張の決定順は env→`mobile-sessions.json`→VSCode 設定→既定（json が VSCode 設定より優先）。タブ⇔セッションの対応は拡張 API で取れないので、タブ名ベースでタブを閉じる機能は作らない。復元は custom-title 付与で一覧に同名で出す（`sync-remote-titles.mjs`）→ VSCode 履歴から開き直す。

## 索引の要約
- /clearは削除せず。全PC配布済 (PR#53/#57)。current-session.json が単一で並行セッションを混同
