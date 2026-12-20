---
name: feedback-shared-worktree-parallel-sessions
description: 同じリポジトリを複数セッションが同時に触ると git commit -a が他人の作業を巻き込む。並行時はworktree分離か対象ファイル明示stage
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b3eabd97-c865-409e-a2d1-565ee8149282
  modified: 2026-08-20T04:55:57.883Z
---

同一リポジトリ（`~/Downloads/orgiast-claude-rules`）を**複数の Claude セッションが同時に触っていた**ため、2026-08-19 に次が起きた。

- 別セッションが `git commit -a` 相当で、**私が stage 済みだった4ファイル（tool-adoption-check.mjs / register-hooks.mjs / install-orgiast.ps1 / selftest-guards.mjs）を自分の "fix(plaud)" コミットに巻き込んで main へ push** した。結果、私の変更は**レビューを経ずに main へ入り**、PR を作る先が消えた（`git commit` は「no changes added」で失敗、HEAD は相手のコミット）。
- 逆に私も、相手の**未コミットの plaud 編集を仕様外変更と誤認して `git checkout --` で戻した**（相手は再適用してコミットしたため最終的な損失はなかったが、他人の作業を消す操作だった）。

**Why:** 作業ツリーは1つしかないので、ステージ領域・HEAD・未コミット変更が**セッション間で共有される**。「自分が触っていないファイルが modified になっている」＝他セッションの進行中作業である可能性が高く、`-a` での一括コミットや安易な `checkout --` は他人の成果を巻き込む/消す。

**How to apply:**
- 並行の気配（自分が触っていない modified ファイルがある）を見たら、**`git commit -a` / `git add -A` を使わない**。必ず対象ファイルを列挙して stage する。
- 長い作業をするなら `git worktree add <別ディレクトリ> -b <branch>` で**ツリーごと分離**する（共有ツリーの HEAD を切り替えると他セッションが混乱する）。
- 自分の担当外のファイルが変更されていたら、**revert する前に `git log`/内容で持ち主を確認**し、原則そのまま放置して PR から除外するだけにする（消さない）。
- commit 前に `git status` を読み、**意図したファイルだけが staged か**を毎回確認する。push 済みか（`origin/main` との一致）も確認してから PR を作る。

**続報(2026-08-20): 引き継ぎメモの前提そのものが陳腐化する。** 「未コミットで残っているマキモノ成果を検証して main へ載せる」という引き継ぎで着手したら、**前夜のうちに別セッションが PR #22 としてマージ済み**だった（`hook-selfcheck` への登録も selftest 追加も完了済み）。前提を信じて実装に入れば二重実装か既存破壊だった。→ **着手の最初に `git fetch && git log --oneline -10` と `git ls-files | grep <特徴語>` と `git show HEAD:<file> | grep <新機能マーカー>` で「もう入っていないか」を確認する**。入っていたらタスクは「実装」ではなく「検証」に変わる、と即座に方針転換する。

**稼働中セッションの検知は mtime が確実**: `git status --porcelain` で自分の担当外の差分を見つけたら `stat -c '%y %n' <files>` と `date` を並べる。**mtime が数分以内なら今誰かが編集中**なので触らない。この日は `tools/selftest-guards.mjs` が私の作業中に `UU`(未解決マージ)→`M `(staged) へ遷移するのを観測し、相手が能動操作中であることが確定した。`UU` を見ても `git add` で「直してあげる」のは相手の staging への介入なので禁止。`git stash list` / `git worktree list` も他セッションの作業置き場なので消さない。

**検証は共有ツリーを汚さずできる**: 既存の隔離 worktree が目的のコミットを指しているならそれを再利用して selftest を走らせる（この日は `wt-makimono`＝当該マージコミットがあり 31件 ALL PASS を確認できた）。ツール実機検証は `ORGIAST_HOME` を一時ディレクトリへ向け、**一時側に状態が書かれた かつ 本物の `~/.claude` の mtime が変わっていない**の両方を確認して初めて隔離が効いたと判定する。

**共有される非gitファイルは lost update が起きる（2026-08-20 実際にやった）**: `~/.claude/next-session.md` を**2セッションが同時刻に `/session-close` で書き**、私の書き込みが相手の成果記録（PR #24 完了等）を丸ごと消した。gitと違いindexが守ってくれないので衝突が検出されない。→ **共有ファイルは「読む→加工→書く」の間隔を最小にし、書く直前に mtime を確認して読み直す**。書く前に必ず `cp <file> <file>.bak.<日付>-<用途>` を取る（今回これで完全復元できた）。既存セクションを**丸ごと差し替えるのではなく追記に寄せる**。復元後の検証は `diff <(sort bak) <(sort now) | grep '^<'` で「消えた行」を目視する。

**ローカル HEAD を信じない**: 同日3回目の陳腐化。共有ツリーの HEAD が origin より古く、`grep` が「Grok は未実装」と誤答した（実際は PR #24 でマージ済み）。→ **実装済みかの判定は必ず `git fetch origin` 後に `git show origin/main:<file> | grep <マーカー>`** で行う。作業ツリーの grep は「このツリーの状態」しか答えない。

**順序を持つ共有定数の回帰テストは配列"全体"を pin する（2026-08-20 実例）**: PR #24 で `FALLBACK_CHAIN` に grok を入れた直後、別セッションが**マージ前の main を基点に** cerebras を足す編集を作業ツリーで進めており、そのローカル版の連鎖からは **grok が消えていた**。相手のテストは `FALLBACK_CHAIN.slice(0, 2)` しか検査しないため、**grok が落ちても緑のまま通る**。私のテストが配列全体を `deepEqual` で pin していたので、相手が origin/main を取り込む時に**必ず conflict か CI 赤として可視化される**。→ 順序が意味を持つ共有定数（フォールバック連鎖・優先度リスト・ルーティング表）の回帰テストは、**先頭N件の slice や includes ではなく配列全体を deepEqual で固定する**。部分検査は並行編集による静かな欠落を検出できない。

**`MERGED` 表示は「自分の変更が入った」の証明にならない（2026-08-20 実測・最悪の形）**: 共有ツリーで作った `fix/keyserve-401-loud` を push→PR #26→CI緑→squash merge まで通したのに、**main に入ったのは別セッションの LINE 機能の重複コミット**（#25 と同内容）で、私の5ファイルは1行も入っていなかった。別セッションが同じブランチ ref を force-push で上書きし、PR #26 の中身がすり替わっていた（PRのタイトルは私のまま＝表示では気付けない）。→ **マージ後の完了判定は PR の state ではなく「main の実体」で行う**: `gh api repos/<owner>/<repo>/contents/<新規ファイル>?ref=main` か `git merge-base --is-ancestor <自分のcommit> origin/main`。片方でも NO なら着地していない。**再着地は共有ツリーで checkout し直さず `git worktree add <tmp> -b <新branch> origin/main` + `git cherry-pick <自分のcommit>`**（共有ツリーの他セッションの未コミット変更に触らずに済む・今回これで無事再着地）。副作用として main には同じ機能が2回 squash されて入る＝重複マージも疑う。

関連: [[feedback_delegation_paths_fail_silently]] [[feedback_split_sessions_per_task]] [[project_cost_work_loop]]
