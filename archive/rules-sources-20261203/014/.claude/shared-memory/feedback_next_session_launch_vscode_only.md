---
name: feedback_next_session_launch_vscode_only
description: /session-start の次セッション自動起動は VSCode の Claude Code チャットタブ(target=vscode)固定。ターミナル(wt.exe・統合ターミナル vscode-ext とも)禁止、深夜の無人自動実行だけ例外(2026-09-29 kim 確定)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 63c87ceb-f87a-4e12-9cc5-d7e4e7931217
  modified: 2026-09-29T05:40:26.091Z
  count: 2
---

## 🔴 最新の確定 2026-09-29 kim（下の古い記述より優先）
「session-start に関しては**ターミナルは使用禁止**。チャットセッションで統一したほうがユーザーの負担が少ない。
ただし**深夜セッションで自動で行う分には問題ない**。それ以外でよほどの理由があれば使って良い」。
- `target=vscode`（Claude Code チャットタブ・入力欄に置くだけ、Enter 1回は kim）に設定済み（`--set-target vscode`）。
  **`vscode-ext`（統合ターミナルで argv 起動＝自動送信）も禁止側**。Enter 1回を消すために戻さない。
- **Why:** 2026-09-29、vscode-ext で開いた統合ターミナルに AskUserQuestion のメニューが出て、kim が「これどうしたら？」
  と迷った。Enter 1回より「見慣れたチャット画面で統一」のほうが負担が小さいと kim が判断。
- 例外: 深夜・無人の自動実行（headless 等）はターミナル/CLI 可。

`/session-close` → `tools/next-session-launch.mjs` の起動経路は **VSCode 既定**（`pickRoute` は
`codeCli` があれば `vscode`、無い機体だけ `terminal` へフォールバック）。ターミナルで開くのは
`--target terminal` / `ORGIAST_NEXT_SESSION_TARGET=terminal` を明示した時だけ。

**Why:** ターミナル経路は wt.exe で**別ウィンドウの CLI セッション**を立ち上げるため、VSCode 側で
作業中のセッションと並走してぶつかる。2026-08-30 に kim から「session-start がターミナルのセッションと
並行でぶつかってばかり。Claude Code で出来ているならそちら限定でいい、ターミナルは止めよう」と指示。
同日夜だけで Windows Terminal 親の claude が11本溜まっていた（実測）。
それ以前は「VSCode の URI は prompt を送信しないので手数ゼロにならない」を理由にターミナルを既定にして
いたが、**Enter 1回 < 衝突** と kim が判断した。手数ゼロ原則([[feedback_minimize_user_work_absolute]])より
衝突回避を優先する、という例外として覚えること。

**How to apply:**
- 次セッションは VSCode に新タブが開き、入力欄に `/session-start` が入る。**送信は user が Enter 1回**。
  「自動で始まります」と嘘を書かない。
- 拡張 2.1.251 の実体は `claude-vscode.primaryEditor.open(session, prompt)` → webview が
  `setInputText` するだけ（送信しない）。`code` CLI に `--command` は無く、SendKeys 代打ちは
  前面が別アプリだと誤爆するので採らない。
- `--open-folder` を付けない（既存ウィンドウが reload され拡張ホストが再起動して走行中セッションが飛ぶ）。
- 溜まったターミナルセッションを掃除する時は **親プロセス = WindowsTerminal.exe** で選ぶのが確実
  （VSCode タブは親が Code.exe なので巻き込まない）。pid→session の推定は開始時刻マッチだと外れるので、
  復活は `/session-triage` で探す。transcript は消えないので `claude --resume <id>` で戻る。

## 2026-08-30 の実害と現在の状態（重要）
- コードの既定を反転しても**ターミナルが立ち上がり続けた**。真因は「**古いコピーが複数ある**」こと。
  `~/.claude/auto-session-repo/tools/`（git worktree）と、他セッションのスクラッチ worktree
  (`.../scratchpad/wt-flip [feat/next-session-default-vscode]` 等)、そして **main ブランチ**が古い既定のまま。
  同じ作業を**別セッション 835ae155 / c514456c が並行でやっていた**のも重なった → [[feedback_parallel_sessions_duplicate_the_work]]
- **止め方の正解は `~/.claude/next-session-launch.json` の `enabled:false`**。これは古い版も新しい版も読むので
  全コピーを一度に止められる**唯一のスイッチ**。コードを直すだけでは古いコピーが動き続ける。
- 現在この PC は **`enabled:false`（自動起動オフ）**。加えてユーザー環境変数
  `ORGIAST_NEXT_SESSION_TARGET=vscode` を setx 済み（古い版でも VSCode へ向く。ただし**既に走っている
  プロセスは古い env を持つ**ので効かない）。
- 再開するなら: 古い版で走っているセッションが居なくなってから `enabled` を `true` に戻す。
  それまでは次セッションを VSCode の Claude Code タブで手動で開き `/session-start` と打つ。

## 2026-08-30 夜 真因確定 — `settings.json` の env が全部を上書きしていた
「古いコピーが残っているせい」は**誤診**だった。真因は `~/.claude/settings.json` の
`env.ORGIAST_NEXT_SESSION_TARGET = "terminal"`（#144 でターミナル既定にした頃の手書きが残存）。

- Claude Code は settings.json の `env` を**全セッションのプロセス環境に注入する**。
  `pickRoute` は `flagTarget ?? env.ORGIAST_NEXT_SESSION_TARGET` を**既定より先に**見るので、
  **コードの既定を VSCode に直しても、全コピーが env の `terminal` に従い続けた**。
- ユーザー環境変数(`setx` で vscode)は**settings.json の注入に負ける**（実測: User=vscode / Process=terminal）。
  「setx したから直った」は嘘になる。**プロセス env を実際に読んで確かめる**こと。
- 証拠: この確認をしたセッション自身が `親プロセス = WindowsTerminal.exe` で起動していた
  （`lastRoute: "terminal"` / 11:41Z）。`enabled:false` も別セッションに `true` へ戻されていた。
- 対処: settings.json を `"vscode"` に変更（backup `settings.json.bak-20260830-2050`）。
  これで**古い版のコピーも直る**——旧版は `env.ORGIAST_NEXT_SESSION_TARGET === 'vscode'` を見るため。
  実測: 生きた2コピー＋古い2コピー(`wt-dist` / `wt-trust`)の全4本が `--dry-run` で `route:"vscode"`。
- `origin/main` の VSCode 既定は **PR #162 で既にマージ済み**（11:05Z・別セッション）。
  ローカルの commit 1966435 は重複なので main へ出さない → [[feedback_parallel_sessions_duplicate_the_work]]

**How to apply:** 「設定を直したのに効かない」時は、まず `~/.claude/settings.json` の `env` を見る。
env は既定値・ユーザー環境変数・コードの分岐より**上位**にあり、しかも姿が見えない。

## 2026-08-31 再確認（auto-session 51273cfc）— この目的自体は完了。残る2つの穴だけメモ

前回の ✅ 決着から状態は変わっていない（`settings.json` env=vscode / `next-session-launch.json`
enabled:true・lastRoute:"vscode"）。**この目的を次に取る必要はない。**

残っている構造的な穴（今回は着手せず記録のみ）:
1. **`/session-close` → `close-session.mjs` は今も共有 Downloads ツリーを直接実行する**。
   定期タスク5本(nightly-batch等)は PR #170/#172 で「専用クリーンリポ(`~/.claude/nightly-repo`)を
   毎回 origin/main へ同期してから実行」する仕組みに移行済みだが、`close-session.mjs` はこの仕組みに
   乗っていない。今回実測した限り**内容はたまたま一致**していて実害は無いが、
   同じ「main の修正がこの経路にだけ届かない」再発リスクは残っている。
2. **`~/.claude/auto-session-repo` の `tools/next-session-launch.mjs` に孤児化した未コミット差分がある**
   （2026-08-30 20:21頃・PR #169の修正とtrust自動登録を巻き戻す内容）。4時間以上動きが無く、
   他セッションの進行中作業とは考えにくいが、共有ワークツリーのため今回は破棄せず放置した。
   → [[feedback_concurrent_sessions_share_worktree]]

## 決着 2026-08-30 20:55 — 実測で確認、フォールバックも閉じた（PR #169 merged）

- **実測**: runtime パス（`~/orgiast-claude-rules` → `~/Downloads/orgiast-claude-rules` の symlink）で
  **env を空にして**起動 → `lastRoute:"vscode"` / **WindowsTerminal 親の claude = 0本** / VSCode に新タブ1枚。
  env に頼らなくても VSCode へ行くことが確認できた（env は上位の保険として残す）。
- **最後の穴を塞いだ**: `pickRoute` は **codeCli が見つからない時だけ terminal へフォールバック**していた。
  env も古いコピーも潰した状態で terminal が出たら、原因が「codeCli 解決の失敗」だと切り分けられない。
  → **ターミナルは `--target terminal` / `ORGIAST_NEXT_SESSION_TARGET=terminal` を明示した時だけ**。
  VSCode CLI が無い機体では**何も起動せずスキップ**する（PR #169 / tests 27/27）。
- **残る構造的な穴**: このPCの `/session-close` が実際に動かすのは
  `~/Downloads/orgiast-claude-rules`＝**`feat/pc-hardware-spec` に停まった作業ツリー**。
  main にマージしても**この機体には届かない**。「main に入れた＝このPCが直った」ではない。
  → [[feedback_distribution_reaches_which_repo]] [[feedback_concurrent_sessions_share_worktree]]

## 2026-08-31 掃除 — resume は元プロセスを殺さない（二重書き込みの芽）

PR #169 後も **ターミナル親の claude が2本生き残っていた**（PID 41792 / 40508・どちらも
`claude.exe /session-start`・起動は 08-30 **20:41 / 20:45 = 修正が効く前**）。新規発生ではなく取り残し。

- **状態**: 4秒あたり CPU 0.02秒＝完全アイドル（入力待ちで眠っているだけ。ぶら下がりでも暴走でもない）
- **重要な発見**: この2本が持っていた会話 `0d7e2d6e` / `2031979e` は、**両方とも VSCode 側で
  `--resume` されて既に走っていた**（`--resume=0d7e2d6e` の PID が同じ `.jsonl` に書き込み中）。
  つまり `claude --resume <id>` は**元のプロセスを終了させない**。同じ transcript を掴んだ
  live プロセスが2つ並ぶ＝どちらにも入力すると `.jsonl` へ交互追記される。
- **判定手順**（そのまま使える）: ①親を辿って `WindowsTerminal.exe` のものだけ選ぶ（VSCode タブは親が
  `Code.exe` なので巻き込まない）②`(Get-Process).CPU` を数秒あけて2回取り差分でアイドル確認
  ③ `--resume=<id>` を持つ VSCode 側プロセスと突き合わせ、既に再開済みなら安全に落とせる
- **PID→会話の対応**は `--resume` が付かない起動だと commandline から取れない。`.jsonl` の
  **CreationTime とプロセス起動時刻のマッチ**で当てられる（20:41:54→20:42:11 のように十数秒後にできる）。
- 落として `WindowsTerminal 親の claude = 0本` を実測。transcript は消えないので復帰は `claude --resume <id>`。

**How to apply:** 経路を直しても**既に走っているプロセスは直らない**（古い env を持つのと同じ理屈）。
コード修正の verify とは別に「今生きている残骸」を一度数えて掃除する。逆に、生きている残骸を見て
「まだ直っていない」と誤診しないこと——**起動時刻が修正前なら取り残し**であって再発ではない。

## 2026-09-11/26 kim 再確認 — 「VSCode の同じ Window のみ」。target は vscode-ext

kim の指示は2段階で来た。①「ターミナルウィンドウは**使わないで**」②「**VSCODEの同じWindowのみ**」。
Enter 1回を消したくて `ORGIAST_NEXT_SESSION_TARGET=terminal` を入れたが即座に却下された。
**手数ゼロより「窓を増やさない」が優先**（上の 2026-08-30 の判断と同じ結論・再確認）。

- 現在の設定: `next-session-launch.mjs --show-target` → `target=vscode-ext / enabled=true`。
  `vscode-ext` は VSCode 拡張 **orgiast.next-session**（このPCは 0.2.0 を導入済み）経由で
  **今開いているウィンドウの統合ターミナル**に次セッションを出し、prompt を**自動送信**する経路。
  これが効けば Enter も不要になる（素の `vscode` 経路は入力欄に置くだけで Enter 1回が残る）。
- `--open-folder` は**付けない**。付けると `code -n` で**別ウィンドウ**が開く（2026-09-11 に `-r` へ直したが
  その後の改修で戻っている）。既定は open-folder なしなので「今のウィンドウの中」で完結する。
  なお `-r` は現在のウィンドウのフォルダを差し替えるので走行中セッションを壊す＝安易に `-r` 化しない。
- 確認コマンド: `node tools/next-session-launch.mjs --show-target` /
  `--set-target <vscode|vscode-ext|terminal|inline|headless>`。
