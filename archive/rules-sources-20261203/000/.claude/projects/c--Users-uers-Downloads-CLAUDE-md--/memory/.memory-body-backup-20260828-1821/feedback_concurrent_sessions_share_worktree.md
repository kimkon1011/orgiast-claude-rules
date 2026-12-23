---
name: feedback-concurrent-sessions-share-worktree
description: 同じリポで複数のClaudeセッションが並行作業すると作業ツリー(index/HEAD/ブランチ)を共有するため、編集中のファイルが他セッションのcommitに吸収され、ブランチも勝手に切り替わる。小刻みcommitか worktree 分離で守る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-08-27T04:39:27.722Z
---

**実測(2026-08-19, orgiast-claude-rules)**: session-purpose-gate を実装中に、別セッションが同じリポで作業しており ①読んだ直後に `register-hooks.mjs` の内容が別版に入れ替わった ②`git add` 済みの私の修正(onboarding-sync.ps1 のtab化け修正/register-hooks の存在チェック)が**相手のcommit `ff1615e` に吸収**された ③HEADが `session-purpose-gate` から相手の `cost-discipline-enforcement` に切り替わっていて `git commit` が「nothing added」になった。git worktree は1つ＝index/HEADは全セッション共有なので、並行作業は原理的に衝突する。

**How to apply**:
1. **共有リポで作業する時は編集→即commit**（stage したまま長く置かない。置くほど他セッションの `git add -A` に吸われる）。
2. **commit/push 前に必ず `git branch --show-current` と `git status` を再確認**（自分が切ったブランチ上にいる保証はない）。push は checkout 不要な `git push origin <branch>` で行う。
3. **並行が分かっている作業は `git worktree`(EnterWorktree / Agent isolation:"worktree")で物理分離**する。実際この日は別セッションが `wt-monitor` worktree を使っていた。
4. **相手のcommitに吸収されていたら奪い返さない**: 内容が入っているか `git show <sha> -- <file> | grep` で確認し、上位ブランチのPRに乗っているならそれを merge 対象にする（この日は PR #12 ⊂ PR #14 だったので #14 を merge 対象として案内）。
5. 背景の日次同期(onboarding-sync の `git pull`)も同じ作業ツリーを触るので、**リポのファイルを読んだ前提が数分で古くなる**ことを念頭に置く。[[feedback-split-sessions-per-task]]
6. **`git stash` を共有リポで使わない（2026-08-20 実害）**: rebase の前処理で `git stash push -u` を打つと、
   **他セッションの未コミット作業を巻き込んで退避してしまう**。しかも stash 一覧は他セッションのエントリと混ざり
   （実際 `close-wip` / `other-session-wip-plaud-session` / `wip2` 等が6件並んだ）、自分のものがどれか判別できなくなる。
   `git stash pop` は**他セッションのエントリを奪うので絶対に打たない**。
   rebase したい時は **`git checkout -b <branch> origin/main` で新しいブランチを切って作業する**（stash 不要）。
   自分の変更だけを `git add <明示パス>` して commit すれば、他セッションの変更は working tree に残せる。
7. **`git rebase` が「skipped previously applied commit」と言ったら、内容が既に upstream に入っている**。
   自分のコミットが消えたように見えるが、**一部のファイルだけ先に merge されていて残りは失われている**ことがある。
   rebase 後に必ず `git show origin/main:<file> | grep <自分が追加した文字列>` で**ファイル単位で反映を確認**し、
   欠けている分を再適用する（2026-08-20: checklist は入っていたが ONBOARDING の追記だけ失われていた）。
8. **rebase / merge を競合したまま放置して閉じない（2026-08-27 実測）**: 共有リポは作業ツリーが1つなので、
   競合を残すと**そのリポの後続セッション全員が詰まる**。`git branch --show-current` が**空文字**を返し、
   ブランチ判定を入れたツールが誤動作し、`git commit` も通らない。
   実例: `orgiast-claude-rules` が `feat/lines-delegation-directive` の interactive rebase 途中
   （`tools/cost-work-loop.mjs` に競合2箇所）で放置されていた。
   **他セッションの競合は解決も abort もしない**（相手の作業を壊す）。kim へ「どのブランチの rebase が
   どのファイルで止まっている」を明示して申し送りする。自分が rebase を始めたら**そのセッション内で必ず決着させる**。
   なお**配布物は GitHub raw の `/main/` から取るので、ローカルの rebase 途中は他PCへの配布には影響しない**
   （影響はそのリポのローカル作業だけ）。切り分けて報告すること。
7. **共有ツリーでは `git checkout -b` 自体が失敗する（2026-08-26 実測）**: 他セッションの未コミット変更が
   新ブランチ側のファイルと衝突すると `error: Your local changes ... would be overwritten by checkout` で
   **ブランチすら切れない**。stash は禁止(上記6)なので、**scratchpad へ `git clone` して丸ごと別ツリーで作業する**のが
   一番速くて安全だった（`git clone <repo>/.git <scratch>/work` → そこで branch/commit/push/PR/merge まで完結）。
   共有ツリーには一切触らないので、相手の作業を巻き込む経路が原理的に無くなる。
   `gh pr merge --delete-branch` は checkout を伴うので、**この clone 側で実行する**こと。

## 検証中に HEAD ごとブランチを奪われる 2026-08-26

`git checkout -b feat/x` して自分のコミットを作り push した直後、**並行セッションが同じ作業ツリーで `git checkout main` を実行**したため、こちらの HEAD も main に戻された。作業ツリーは1つ＝HEAD も1つなので、ブランチはセッション間で共有される。

**実害**: その後に走らせた hook の端から端まで検証が、**自分が直した版ではなく main の旧版に対して実行され**、期待した deny が出なかった。これを「Codex が export を書き忘れた回帰」と一度誤診断した（実際には export は正しく書かれていた）。

**How to apply**:
- コミット済みなら成果は origin に残るので失われない。慌てて作業ツリーを直しにいかない
- **検証は必ず独立した作業ツリーで行う**: `git worktree add -q --detach <scratchpad>/wt-verify origin/<branch>` を切り、そこで `node --test` と hook の実入力テストを走らせる。終わったら `git worktree remove --force`
- 「直したはずのコードが期待どおり動かない」時は、実装を疑う前に **`git branch --show-current` と `git log --oneline -1` で今どの版を見ているかを確認する**
- `grep -c` の結果が短時間で 0→2 と変わったら、それは自分のバグではなく並行セッションの `git pull` が途中で挟まったサイン

## close-session.mjs は引数なしで「別のセッション」を閉じる 2026-08-26

`node <tools>/close-session.mjs` を**引数なし**で実行したところ、閉じたかったセッションではなく**並行して動いていた別セッションが閉じられた**。引数なしのときは `~/.claude/current-session.json`（hook が書く）を見るが、並行セッションがあるとそこが別のセッションで上書きされている。

**How to apply**:
- **必ず `--session <このセッションのID>` を付ける。** ID は UserPromptSubmit hook が毎ターン `[session] このセッションのIDは …` として渡してくる
- 誤って閉じた場合の復旧: ①`~/.claude/projects/_deleted-backup/_closed/<projectId>/<id>.jsonl` を `~/.claude/projects/<projectId>/` へ戻す ②`~/.claude/closed-sessions.json` の `ids` から当該 ID を除く。**退避コピーは削除しない**（kim 厳命・セッションファイルは消さない）
- 閉じた直後に `closed-sessions.json` の `ids` を読み、**自分の ID だけが入っているか read-back verify する**

**追加(2026-08-27/28 実測)**: `git push` は**他セッションの未pushコミットも一緒に送る**。実際に別セッションの4コミット([A1]/[A2]/測定精度)を巻き込んで push した。また作業ツリーのブランチが `main` → `feat/fleet-liveness` → `feat/pc-hardware-spec` と勝手に切り替わっていた。
→ **push 前に必ず `git log --oneline origin/main..HEAD` を見て、自分の分だけか確認する**。他セッションの分が混ざるなら、CI相当(テスト一式)を通してから送るか、送らずに報告する。**commit する時もファイルを明示指定する**(`git add -A` は他セッションの作業を巻き込む)。自分の成果が main に入ったかは、ブランチでなく `git show origin/main:<path> | grep <目印>` で確認する(別セッションが PR 経由で先に取り込んでいることがある)。
