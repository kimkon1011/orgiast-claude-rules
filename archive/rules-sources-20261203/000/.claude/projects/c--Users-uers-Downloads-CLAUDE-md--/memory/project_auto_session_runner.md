---
name: project-auto-session-runner
description: next-session.md の残TODOを無人で回す auto-session.mjs（夜間03:20＋手動）。claude.exe は VSCode拡張同梱を使う。セッション内からの起動は classifier がブロックする
metadata: 
  node_type: memory
  type: project
  originSessionId: 739b053e-da2a-4e54-80af-2468b230e623
  modified: 2026-08-30T00:37:42.761Z
---

kim 指示（2026-08-26）「`/session-start` を毎回打つのが手間。自動でセッションを立ち上げて残作業を進めてほしい」。
kim 選択で **自律範囲＝main マージ・デプロイまで全部（CI green 条件）** / **起動契機＝夜間自動＋手動の両方**。
PR #59 マージ済み（`0f7036f`）。仕様は `docs/auto-session-spec.md`。

## 構成
- `tools/auto-session.mjs` — `~/.claude/next-session.md` の**先頭ブロック**から残TODOを抽出し、子セッションを headless 起動する。
  `--list`（採用/除外の理由付き一覧）/ `--dry`（プロンプト全文）/ `--count N`（上限3）/ `--timeout-min`。
- `tools/register-auto-session.ps1` — スケジュールタスク `OrgiastAutoSession` を毎日 03:20 に登録（NightlyBatch 03:00 の後ろ）。kim機で登録済み。
- 実行ログ `~/.claude/auto-session/runs/<date>-<n>.json` / ロック `.lock` / killswitch `~/.claude/auto-session/disabled`。

## `claude` CLI はこのPCに単体インストールされていない
`where claude` は空。**VSCode拡張が `claude.exe`（384MB）を同梱している**のでそれを使う:
`%USERPROFILE%\.vscode\extensions\anthropic.claude-code-<ver>-win32-x64\resources\native-binary\claude.exe`
**バージョンを固定してはいけない**（拡張は自動更新される）。ディレクトリ名を**数値セグメント比較**で解決する
（文字列ソートだと `2.1.9 > 2.1.245` になる）。

- 起動: `claude.exe -p "" --output-format json --model opus --permission-mode acceptEdits --add-dir <cwd>` で
  **プロンプトは stdin から流す**。日本語長文を Windows の argv に乗せると壊れる。stdin 経路は実測で通る。
- 1回の headless 起動だけで **cache_creation 約64k tok** を払う（CLAUDE.md＋system prompt の床）。
  無人 runner の既定を `--count 1` にしているのはこのため。[[feedback_cost_is_input_context_not_output]]

## セッション内から起動すると classifier に止まる（2026-08-26 実測）
Claude Code のセッション内で `node tools/auto-session.mjs --count 1` を実行すると
**auto モードの classifier が deny する**（Claude が Claude を自律起動することへの正規の関門）。迂回しない。
正規の経路は次の2つ:
1. スケジュールタスク `OrgiastAutoSession`（03:20・セッション外なので classifier を通らない）
2. kim が**普通のターミナル**（PowerShell / VSCode のターミナル。Claude Code のチャット欄ではない）から手打ちする

## 他セッションと衝突しないための除外条件
このPCは実測で**同時20セッション**まで膨れる（2026-08-26 13:41 時点で assistant ターンが同一分に8本）。
`todoExclusionReason()` が次を除外する: 取り消し線（完了済み）／判断待ち・未決／ブロック中／
**他セッションが着手中**（`別セッション`＋`着手` or `着手中`/`作業中`）／**未来日ゲート**（`YYYY-MM-DD 以降` が今日より後）。
実物の `next-session.md` で 7件中2件が日付ゲートで除外されることを確認済み。

## Codex 実装のレビューで潰したバグ（再発しやすい型）
初回実装は**合成サンプルでは 6/6 緑なのに、実物の `next-session.md` では TODO が 0 件**だった。
原因: ①見出し照合が完全一致で、実物は `## 残TODO（次の1件を先頭に）` と括弧書きが付く
②番号付き項目が複数行にまたがる（継続行がインデントされている）。
また `pickCwd` のテストが実機のパス存在に依存し、WSL で緑・Windows で赤になっていた（存在判定を注入可能にして解決）。
→ **合成フィクスチャだけのテストは「実物で0件」を隠す**。パーサは必ず実物を1回食わせて件数を見る。
[[feedback_llm_stub_tests_hide_prompt_defects]] [[feedback_test_under_real_runtime_conditions]]

## 無人セッションの試行錯誤は VSCode で読める（2026-08-26 実測）
headless セッションも**対話セッションと同じ場所**に全記録を残す:
`~/.claude/projects/<cwdスラッグ>/<セッションID>.jsonl`（user / assistant / ツール呼び出し / 添付が全部入る）。
スラッグは**作業ディレクトリのパスの英数以外を `-` に置換**したもの。実在2件で照合済み:
`C:\Users\uers\Downloads\orgiast-claude-rules` → `C--Users-uers-Downloads-orgiast-claude-rules` /
`c:\Users\uers\Downloads\CLAUDE.md配布` → `c--Users-uers-Downloads-CLAUDE-md--`（`.` も日本語1文字も1個の `-` になる）。

**罠**: 履歴一覧（`/resume`）は**今 VSCode で開いているフォルダの分しか出ない**。
`~/.claude/sessions/*.json` は PID 単位の稼働状態で、resume の索引ではない。

→ **kim 要望で cwd を `CLAUDE.md配布` に固定した（PR #62）**。transcript の保存先はセッションの cwd で決まるので、
cwd を kim が普段開いているフォルダに向け、実際の作業対象リポジトリは `--add-dir` とプロンプト明記で渡す。
- `HISTORY_CWD = 'c:\Users\uers\Downloads\CLAUDE.md配布'` は**小文字ドライブで固定**。実測でこの表記だと
  既存バケット `c--Users-uers-Downloads-CLAUDE-md--` に入る（新規ディレクトリは作られない）。`C:` だと別バケットになる。
- `CLAUDE.md配布` は **git リポジトリではない**ので、プロンプトで `git -C <repo>` / `codex-do --cwd <repo>` を強制する。
- `--add-dir` 経由で cwd 外のリポジトリに git を通せることを実測済み。

## `--permission-mode acceptEdits` は Bash を止める（2026-08-26 実測・重要）
headless で `--permission-mode acceptEdits` を渡すと**ファイル編集だけ**が自動承認され、
**Bash は承認待ちで止まる**。子セッションは「ユーザー承認待ちのため、プロンプトで許可してください」を返して終了した
＝無人セッションが最初のコマンドで固まる。
**`--permission-mode` を渡さない**のが正解で、`~/.claude/settings.json` の既定 `auto`（§1.14）を継承して Bash が通る
（実測: `git -C … rev-parse --abbrev-ref HEAD` → `main`）。回帰テストで「`--permission-mode` を含まない」を固定済み。
`--dangerously-skip-permissions` は使わない（auto の classifier を残したまま無人化できるので不要）。

runner 側（PR #61）で `runs/*.json` に `sessionId` / `transcript` / `resumeCommand` を持たせ、
標準出力と Discord 通知にも transcript パスと `claude --resume <id>` を出すようにした
（`--output-format json` は最終結果しか返さないので、試行錯誤は transcript 側にしか残らない）。

## 全アカウント・全PCへの展開（2026-08-26・PR #67 / #68 / #69）
kim 指示「全アカウントで別のパソコンでも実行されるように」。**各PCは自分の `next-session.md` の残TODO だけ**を消化する
（中央から作業を配らない）。`next-session.md` が無い機体は何もせず exit 0。

- **ハードコード全廃**: リポジトリルートは `path.resolve(import.meta.dirname,'..')` で自分の位置から求める。
  案件キーワード→リポジトリの対応表は機体ローカル設定 `~/.claude/auto-session.json`（配布物ではない）へ。
  無い/壊れていても throw せず空表として扱い、全TODOがリポジトリルートで走る＝他PCの正しい既定。
  `claude` の解決は `CLAUDE_CLI` 優先＋プラットフォーム接尾辞（`-win32-x64`/`-darwin-arm64`）を決め打ちしない。
- **kim機の `auto-session.json`**: `ブース制作` → `Downloads\ブース制作アプリ`、
  `aujust` → `Downloads\CLAUDE.md配布\aujust-deploy`（**これが aujust-sales-automation の実クローン**。
  `Downloads\aujust-sales-automation` は存在しない）[[feedback_aujust_deploy_is_same_repo]]

### 配布の穴と塞ぎ方（重要な一般則）
`onboarding-sync` は `tools` / `rules-extracted` / `skills` **ツリー全体**を配るので**ツール本体は他PCへ届く**。
届かないのは**スケジュールタスクの登録**だけ（`install-orgiast.ps1` を再実行しないと行われない）。
→ `hook-selfcheck.mjs`（SessionStart）に `REQUIRED_TASKS` と `missingScheduledTasks()` を足し、
win32 で `schtasks /Query` して欠落分の `register-*.ps1` を実行する自己修復を入れた（20時間ガード付き）。
**実機で end-to-end 検証済み**: タスクを削除 → hook-selfcheck 実行 → 自動再登録 → 次回 03:20 に復帰、2回目は無音。
→ 一般則: **新しいスケジュールタスクを配るときは、必ず `hook-selfcheck` の `REQUIRED_TASKS` にも載せる**。
インストーラだけに書くと既存端末には永久に届かない。[[feedback_distributed_hooks_never_registered_on_windows]]

即時展開は既存の中央キュー `fleet-command.json` に `task: "rules-resync"` ＋新しい `runId` を積んで行った
（各PCが 03:15 に `onboarding-sync --force` を1回だけ実行）。`_allowed_tasks` に含まれる非破壊タスクのみ使う。

## 初回の実走結果（2026-08-27 03:20・完走したが「完走したことが伝わらなかった」）
子セッションは**実際にコード変更→PR→CI→マージ→本番検証まで完走した**（aujust 名刺同期・PR #76/#77/#81、
`名刺 form sync` 68秒→4秒、`updatedExisting` 27→0）。自律範囲の想定どおり動くことは実証済み。

**が、45分の timeout で `taskkill /T /F` され、成果が1つも表側に出なかった**:
`--output-format json` の stdout は**最終結果の一括出力**なので kill で丸ごと消える →
`extractSessionId(stdout)` が空 → transcript も resume も PR 番号も取れず、Discord は
`timeout | 45分 | (取得できず)` だけ。kim には「夜間に何かやったのか分からない」状態になった。
kill の直前に子がやっていたのは `for i in $(seq 1 55)` で GHA schedule の完了を待つ**ポーリング**＝
作業ではなく待機で timeout を使い切っていた。

→ PR #70 で是正（**stdout に依存する設計そのものが誤り**）:
- **逐次サマリファイル** `runs/<day>-<n>.summary.md` を**子の起動前に予約**し、節目ごとに追記させる。
  kill されても残る唯一の経路で、Discord 通知にも本文を載せる
- **5分超のポーリングを禁止**。待つ必要があるなら残TODOに検証だけの1行を足して終了させる
- 開始から `timeoutMin - 10` 分でまとめに入らせる／既定 timeout 45→60分
- stdout が空でも、実行時間窓内に**作成された** jsonl の `birthtime` から session_id を復旧
  （`mtime` だと並行中の対話セッションを誤って掴む。実測で夜間の `c6636bcd` を正しく特定できた）
- **完走した run だけ** `closed-sessions.json` に登録（timeout/failure を退避すると `claude --resume` で拾えなくなる）
  ＝ headless には `/clear` が無いので、これが対話の `/session-close` 相当

## 夜間ジョブは対話セッションが共有するツリーから実行してはいけない（PR #74/#75・重要）
タスクは共有クローンの `tools/auto-session.mjs` を**直接**実行していた。このリポジトリは
**複数の対話セッションが共有する作業ツリー**なので、夜間に走るコードが
「たまたま誰かが checkout していたブランチの、**編集途中**のファイル」になる。
2026-08-27 時点で実際にそうなっていた（HEAD が別セッションの `feat/lines-delegation-directive`＝main より古く、
`auto-session.mjs` はそのセッションが未コミットで編集中）。**#70 の修正は今夜の実行に入らないところだった**。

→ `tools/auto-session-launcher.mjs` を追加し、タスクはこれだけを実行する:
`node ~/.claude/auto-session-repo/tools/auto-session-launcher.mjs`
- `origin/main` に固定した **detached worktree**（`~/.claude/auto-session-repo`）を用意しそこから起動
- 共有ツリーには **`fetch` しかしない**（`checkout`/`pull`/`reset` をしない）＝対話セッションの HEAD を奪わない
- 毎回 `checkout --detach` → `reset --hard origin/main` → `clean -fd` で**常に最新の main**。
  detach を先にするのは、夜間セッションが作業ブランチを checkout したまま終わると
  `reset --hard` が**そのブランチの ref ごと**動かしてしまうため
- fetch/reset に失敗しても既存 tree があれば起動する（ネットワーク断で夜間実行が消えない）
- 実測でランチャー自身が `7f2299c → fc557a0` へ自己更新することを確認＝配布物が自動最新になる

**副作用**: `DEFAULT_REPO` は自分の位置基準なので、orgiast-claude-rules 系の TODO は固定 tree で作業する。
これは劣化ではなく**改善**（対話セッションとファイルを取り合わない）。案件キーワードで引く
`ブース制作`/`aujust` は `~/.claude/auto-session.json` の対応表どおり実クローンへ向く。

## 日付は必ずローカルにする（PR #76）
`runs/*.json` のファイル名・ブランチ名・通知ヘッダが `toISOString().slice(0,10)` の **UTC 由来**で、
**03:20 JST の実行が前日の名前**で保存されていた（実測: 08-27 の実行が `runs/2026-08-26-2.json`）。
夜間バッチは JST 03:20 ＝ UTC 前日18:20 なので**毎回ずれる**＝ログを日付で探すと必ず外す。
`localDate()` に統一済み。**夜間に走るものの日付は必ずローカルで組む**。
併せて timeout/failure の通知行に stderr 末尾200文字を「理由: …」として出す
（サマリが書かれる前に死ぬと stderr だけが手掛かりになる）。

## 同じファイルを別エージェントが並行で直している（2026-08-27 実測・要注意）
私が「timeout で成果とセッションIDが失われる」修正を PR #72 で出した13分前に、
**別経路が PR #70 で同じ問題をより良い方法で解決してマージ済み**だった（#72 は CONFLICTING → クローズ）。
`auto/<yyyymmdd>-<slug>` ブランチ（＝この runner が子セッションに指示している命名）で
#70/#74/#75 が立て続けに入っており、memory ファイルまで並行更新されていた。
→ **能動的に直す前に `gh pr list --state all --limit 8` と main の実物を必ず見る**。
出し直しは古いブランチからではなく `origin/main` から切った**専用 worktree**で行う
（共有ツリーの他セッション未コミット分を巻き込まない）。[[feedback_stacked_pr_never_reaches_main]]

## 他PCへは届いていない（2026-08-27 実測・未解決）
`fleet-command.json` に積んだ `rules-resync` を実行したのは **kim機1台だけ**。
同じ夜のフリート生存digest が `🚨 72h超/未報告: 14台` を報告しており、
**14台はフリートポーラー自体が動いていない**ので中央キューに何を積んでも届かない。
auto-session の配布は、この無音14台を先に直さないと成立しない。[[project_fleet_status_sheet_sync]]

関連: [[feedback_delegation_paths_fail_silently]] [[feedback_concurrent_sessions_share_worktree]] [[feedback_codex_for_coding]]

## 1晩1件 → 残TODO全件へ（2026-08-30・PR #128）
kim 指示「たまっている session-start の内容を全部それぞれセッションを立ち上げて夜間に実行」。
- `--count all`（数値上限は 3 → 12）と `--deadline HH:MM` を追加。締切は**起動時刻より後の直近の HH:MM**
  （夕方の手動起動が「同日07:30は過ぎている」で静かな no-op になるのを防ぐ）。
  子を起動する前に残り時間を見て、10分未満なら打ち切り／timeout 未満ならその分に縮める。
  **未消化件数は runs JSON・summary・Discord 通知に必ず出す**。
- **実タスクは 00:30 開始 `--count all --timeout-min 35 --deadline 07:30`**（7時間 ÷ 35分 = 12枠）。
  TODO が先・feedback issue が後ろなので、`--feedback-count` は既定1のままにして残TODOを優先させている。
- 除外を2つ追加。`このPC(では実行不可|の残TODOではない|で再試行させない)` と
  `(別|他)セッション` × `(着手|進行中|作業中|未コミット差分)`。前者は**必ず失敗する作業に子1回分(約64k tok)を払っていた**。
  ただし「別セッションで発見／の積み残し」だけの項目は採用のまま（自分が消化すべきTODO）。
- **引き継ぎの追記で同一TODOが2箇所に載る**と同じセッションが2つ立つ。`dedupeKey`/`dedupeTodos` で後勝ち除去し理由を `--list` に出す。
- `register-auto-session.ps1` が**実機と乖離**していた（共有ツリーの `auto-session.mjs` 直実行のまま）。
  hook-selfcheck の自己修復で再登録が走ると**#74/#75 で直した launcher 起動が古い形に巻き戻る**ところだった。
  → 一般則: **実機のタスクを手で作り替えたら、register-*.ps1 も同じ回に合わせる**。
  hook-selfcheck は**タスクの存在しか見ない**ので、引数・時刻の変更は削除→再登録しないと反映されない。

## 夜間の結果を無人で観測・診断・自己修復する（2026-08-30・PR #132/#135/#136）
kim 指示「今晩11件が立ち上がるか観測して、できていなければ原因を調べて解決して。**毎回セッションと向き合う時間が長いので自動化して**」。
人も対話セッションも夜間は起きていないので、**観測・切り分け・修復・報告そのものをタスク化**した。

- `OrgiastAutoSessionVerify`（毎日07:45）が `tools/auto-session-verify.mjs` を走らせる。
  前夜を判定し原因を1つに絞り、直せるものを直して **Discord に1通**出す。
  切り分け順: killswitch → タスク未登録 → **引数ずれ** → 未発火 → ロック → launcher失敗 → 原因不明。
  自己修復は**タスク再登録**と**死んだpidの6時間超ロック削除**のみ。killswitch削除・日中の子起動・next-session.md書換は禁止。
- 判定の土台として `auto-session` が**子を1件も起動する前に `runs/<day>-manifest.json`** を書く
  （子が next-session.md を書き換えるので、翌朝に同じファイルを読んでも予定件数を復元できない）。
- `auto-session-launcher` は `~/.claude/auto-session/launcher.log` に start/abort/exit を残す。
  それまで **`stdio:'inherit'` でタスクスケジューラ経由の stdout/stderr は捨てられ、起動前に死ぬと痕跡ゼロ**だった。

### 実測で見つけた3つの罠（どれも「静かに全滅」型）
1. **`spawn()` は Windows で EFTYPE/EINVAL を同期 throw する**。`new Promise` の executor 内で呼んでいたため
   例外が Promise の外へ抜けて main ごと exit 1。**runs レコード0件・通知なし・残りのTODOが全部道連れ**。
   `child.on('error')` は非同期エラーしか拾わないので塞げていない。→ spawn を try/catch で包み、
   1件ごとにも try/catch を掛けて次のTODOへ進む。**サンドボックス(`ORGIAST_HOME`分離＋スタブ実行ファイル)で
   通しに踏んで初めて出た**。単体テストでは出ない型。
2. **`/session-close` は新ブロックを先頭に積み、古いブロックを `---` で下に残す**が、
   `parseHandoff()` は**先頭ブロックしか読まない**。実物は1日で6ブロック積み上がり、
   消化したい11件が読まれない位置に落ちていた（採用が11→3件に見えた）。→ 全ブロックを先頭優先で連結。
   併せて「（下にそのまま残してある）」「以下は**下の別ブロックの残TODO**…」型の**案内文**を
   `参照のみ` で除外（後者は太字を含むので別条件が要る）。
3. **`schtasks` の出力は日本語Windowsでは cp932**。utf8 で読むと `State` が化けたまま Discord 通知に載る。
   `TextDecoder('shift_jis')` で解く。

一般則: **「動いているはず」の夜間経路は、実行ファイルをスタブに差し替えて一度通しで踏む**。
[[feedback_distributed_tooling_silent_noop]] [[feedback_exit_zero_hides_nightly_batch_failure]]

## 索引の要約
- 夜間00:30 `--count all --timeout-min 35 --deadline 07:30`、07:45にverifyが観測→自己修復→Discord1通。spawn同期throw/先頭ブロックのみ読む/cp932の3罠 [[feedback_scheduled_jobs_need_pinned_checkout]]

## 完了TODOの書き戻しが効いていなかった（2026-08-30・PR #145）
PR #136 で残TODOを**全ブロック**から集めるようにしたのに、書き戻しは先頭ブロック前提のまま2つとも壊れていた:
①`markTodoDone()` が `firstBlockBounds()` で先頭ブロックしか見ない ②**`markTodoDone()` は runner から
どこからも呼ばれていない**（参照は定義とテストだけ）。唯一の書き戻しは `buildPrompt()` の自然言語指示で、
これも「先頭ブロックの」と書いてあった。→ `--count all` にしても**毎晩おなじ先頭12件を再実行し、
13件目以降に永久に到達しない**（採用51件 vs 1晩12枠）。

直したこと: 全ブロック対象＋`(?!~~)` で取り消し線済みは再マッチしない／**重複は全件マークする**
（同一TODOが複数ブロックに残っているケースが実物で10件。片方だけ消すと双子が翌晩また採用される）／
子が `success` で終わったら **runner 自身が書き戻す**（書く直前にディスクから読み直し、
他セッションの並行更新を古いスナップショットで踏み潰さない）／該当行なしは no-op・例外は warn だけ。
検証は**実物の `next-session.md`**で行った（75件中 採用46件すべてが一致、変わるのは1行だけ、no-match 0）。
[[feedback_distributed_instructions_need_completion_writeback]] [[feedback_concurrent_sessions_share_worktree]]

## 「新構成の初回の夜」は Next Run Time で数える（2026-08-30）
verify（07:45）とスケジュール変更（03:20→00:30 `--count all`）を**当日の実行時刻より後に**登録したため、
verify は未実行（`Last Result 267011` = HAS_NOT_RUN）、本体の Last Run は旧設定の 03:20 のままだった。
`--count all` の夜はまだ一度も来ていない。詳細: [[feedback_rescheduled_task_first_fires_next_day]]
- `auto-session-verify.mjs --dry` は 08-30 に対し「実行記録1件・マニフェスト無し＝旧仕様の実行か」と
  **実態どおり**の判定を返した（初日誤検知は無い）。webhook は `cost-monitor.env` / `cost-reporter.env` 両方に在る
- 完了TODOの書き戻しが未配線で毎晩同じ12件を再実行していた(PR #145)

## 完走しても exit 1 で終わる（2026-08-31 実測・監視の誤報）
2026-08-31 の夜間実行は **15/15 完走（成功15 / timeout0 / 失敗0、verify は `ok`）** だったのに、
`OrgiastAutoSession` の LastTaskResult は **1**。原因は launcher の**最後の後片付け**で、
`[auto-session-launcher] 警告: detach pinned worktree に失敗しました: 終了コード 1` が出て
それが終了コードに載っている（本体の成否とは無関係）。
[[feedback_exit_zero_hides_nightly_batch_failure]] の**裏返し**で、こちらは「成功を失敗と誤報する」型。
タスクスケジューラの結果コードだけを見ると毎朝「夜間セッションは失敗」と読める。
**判定の一次ソースは `~/.claude/auto-session/verify/<day>.json` の `verdict`**（`runs/*.summary.md` が実体）。
launcher.log の `exit <n>` は本体の成否ではない。
直す時は「後片付けの警告は exit コードに載せない／本体の成否だけを返す」。
