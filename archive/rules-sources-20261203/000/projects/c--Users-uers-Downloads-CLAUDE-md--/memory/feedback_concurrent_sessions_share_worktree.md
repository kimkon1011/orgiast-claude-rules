---
name: feedback-concurrent-sessions-share-worktree
description: 同じリポで複数のClaudeセッションが並行作業すると作業ツリー(index/HEAD/ブランチ)を共有するため、編集中のファイルが他セッションのcommitに吸収され、ブランチも勝手に切り替わる。小刻みcommitか worktree 分離で守る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 188d3d2a-4a03-4843-898d-487bb1c51474
  modified: 2026-09-11T02:33:08.109Z
  count: 7
  critical: true
  status: PROMOTED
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

**追加(2026-08-30 実測・被害あり)**: **未追跡ファイルは他セッションの commit と同時に消える**。書き上げて動作確認まで済ませた新規2ファイル(`tools/gemini-mcp.mjs` / 同 `.test.mjs`)が、数分後に**跡形もなく消滅**した。同時に HEAD には別セッションの新しいコミットが載っており、作業ツリーの汚れが 75 → 72 件に減っていた＝**他セッションが commit のついでに未追跡ファイルを掃除した**。`git status` が `??` のままのファイルは、他セッションから見れば「掃除してよいゴミ」に見える。
→ **新規ファイルは書いたらすぐ `git add` + `commit` して追跡下に入れる**(push は不要。ローカル commit だけで巻き添えを防げる)。「レビュー前だから commit しない」で置いておくと消える。復元できたのは本文がまだ会話の文脈に残っていたからで、テストファイルは読んでおらず**作り直しになった**。

**追加(2026-08-30 実測・二重着手)**: **引き継ぎ票の同じ「次の1目的」を、複数セッションが同時に着手する**。
`/session-start` した本セッションが `MEMORY.md` 索引の構造変更に着手した時点で、別セッション `ca0749d7` が
**同じTODOを既に実装・検証・commit し終えていた**(`6735ead` / 索引 22.8KB→15.1KB)。
`next-session.md` は着手中であることを記録しないので、票を読んだだけでは分からない。
→ **着手宣言の直前に、同じ対象を触っている生きたセッションがいないか実測する**。
`ls -t ~/.claude/projects/<projectId>/*.jsonl | head` で直近数分に書き込みのあるものを拾い、
`tail -c 400000 <f> | grep -c <対象キーワード>` でヒット数を見る(ヒットが突出したものが実行中)。
対象ファイルの mtime と `git log --oneline -3` も同時に見る——**自分が読んだ数分後には別セッションが書き換えている**。
いた場合は着手せず、譲るか合流する(SendMessage)。**「票に書いてあるから未着手」ではない**。

10. **`clasp push -f` は git の commit/branch/worktree 状態と無関係にローカルファイルをそのまま本番へ送る（2026-09-08実測・ブース制作アプリ）**:
    git worktree で隔離しても、それは「自分がpushする内容」を守るだけで、**他セッションが共有ディレクトリ
    (`c:/Users/uers/Downloads/ブース制作アプリ` 等)から `clasp push -f` を実行すれば、そのセッションの
    未完成コード（`CommandQueue.js`のwhitelist追加が無い版、等）でリモートのApps Scriptプロジェクトが
    上書きされる**。この時はリモートに追加した検証用whitelist(`Checklist_submitRush`等)が数分後に
    消え「unknown command」に戻った。GASにはリモート型（このリポは remote 未設定）が無いため、
    git側の保護（PR/merge/review）が一切効かない。
    → **clasp を使うリポでは、"何が今リモートに乗っているか" は `git log` ではなく
    実際に対象のGAS関数/エンドポイントを叩いて確認するしかない**。pushしたら直後に対象機能を
    もう一度実行して確認し、時間が経ってからの再確認では「消えていても自分のせいではない」ことを
    念頭に置く。恒久策なし（他セッションの push を止める権限は無い）。関連:
    [[feedback-booth-drive-cmdqueue-enables-live-verify]] [[feedback-gas-test-files-in-src-kill-whole-project]]

## 索引の要約
- 他方git checkoutでHEAD奪取。`git worktree add`で検証 [[feedback_shared_worktree_parallel_sessions]]
- clasp push はgit状態と無関係にリモートApps Scriptを上書きする（上記10）

## 同じTODOを2セッションが「別々の設計」で同時に解いた（2026-08-30 夕）

`MEMORY.md` 索引の構造変更を、こちらが分析している最中に**別セッションが別方式で実適用した**
（wikilink到達性で索引を243→160件へ削る `memory-index-graph.mjs`。所要 約20分の間の出来事）。
ファイル衝突ではなく**設計衝突**なので、`git status` にも mtime にも「競合」としては現れない。

**気付けた理由は、着手前に対象ファイルを実測し直したから**。引き継ぎ票の「22,410B」を信じて
そのまま書き換えていたら、相手の適用結果を黙って捨てていた。
→ **引き継ぎ票の数値は着手時に必ず取り直す**。数十分で変わる。

**やったこと**: 相手の設計を消さずに包含した。2階層(サブ索引に全件列挙)は到達可能性を自動的に満たすので、
相手の不変条件は壊れない。相手の memory には「v2 で置き換えた」と追記し、
相手のツール・テスト・keepリストは**1行も削っていない**。
[[feedback_index_reachability_not_enumeration]] [[feedback_memory_index_is_byte_capped]]

**未コミットのまま残した判断**: 相手の `memory-index-graph.mjs` / `memory-index-verify.mjs` は
まだ untracked（main に無い）。こちらが当てた v2 ガードはその上に乗っているので、
**commit すると相手の未完成の作業ごと main に入る**。だから触らず、引き継ぎ票に明記して残した。

9. **委譲AIを共有チェックアウトで走らせて中断すると、壊れた実行パスが残る（2026-09-05 実害・自分でやった）**:
   Codex への委譲を専用 worktree ではなく共有チェックアウト（`~/Downloads/orgiast-claude-rules`、
   `~/orgiast-claude-rules` はここへの **JUNCTION** で実体は1本。フックが実際に読むのもここ）で走らせ、
   途中で `TaskStop` した。結果、**存在しないモジュール `./codex-cooldown.mjs` を import する
   PreToolUse フック**が残り、フックが起動のたびに壊れる状態になった（作りかけの版だけが書かれ、
   モジュール本体は書かれる前に止まったため）。
   - **委譲は必ず `git worktree add` した使い捨てツリーで走らせる**。特に**フック・CLI の実体そのもの**を
     編集させるときは、実行パスと編集パスを物理的に分ける
   - **中断＝無害ではない**。`TaskStop` したら必ず `git status` と `git diff origin/main -- <触らせたファイル>`
     を見て後片付けする。テストが通っていても、import 先が無ければフックは実行時に落ちる
   - 復旧は `git checkout origin/main -- <files>`（マージ済みの正解版へ戻す）。
     ただし共有ツリーなので、**そのファイルに他セッションの作業が入っていないことを diff で確認してから**行う
     （このときは相手のブランチが無関係な領域だったので安全だった）
   - 関連: [[feedback_codex_limit_does_not_stop_claude_code]]

## 「未コミット190件」の6割超は幻——HEADが古いだけ（2026-09-06 実測）

共有チェックアウトの `git status --porcelain` が **191件**まで膨らみ、引き継ぎ票には
「全件分類して0件にする」と書かれていた。**この目標設定が間違い**だった。実測すると:

| 区分 | 件数 | 正体 |
|---|---:|---|
| origin/main と**バイト同一** | **123** | 幻。HEAD が古いブランチに固定されているだけ |
| 実行時に湧くゴミ(ログ/一時) | 15 | `.gitignore` へ(PR #276) |
| 本当に差分がある | 45 | **他セッションの作業中のファイル** |
| main に無い新規 | 8 | 同上 |

原因は共有ツリーが `auto/20260901-rule-compliance-cron` @ `d319a6c` に居座っていたこと。
**「汚れている」ように見えるファイルの大半は、中身が既に main に入っている**。

**How to apply:**
- **`git status` の件数を目標にしない。** 掃除する前に必ず
  `git show origin/main:<f> | cmp - <f>` で**1件ずつ main と突き合わせる**。同一なら触る必要が無い
  （HEAD を動かせば消える）。件数だけ見て消すと、他セッションの実作業を巻き込む
- **HEAD の移動は「リポが静かな時」しかやってはいけない。** この時は
  `find ~/.claude/projects/<projectId> -name '*.jsonl' -mmin -5` が**5セッション**を返し、
  リポ内のファイルが**同一分内**に更新されていた。着手前に必ずこれを測る
- **`git cherry origin/main HEAD` の `+` は「main に無い」を意味しない。**
  squash merge は patch-id を書き換えるので、内容が入っていても `+` が出る。
  判定は `git diff HEAD origin/main -- <f>` と、追加した文字列の `grep` で**ファイル単位**に行う
  （この時は5コミット全てが main に取り込み済みで、救出すべきものはゼロだった）
- **ゴミは消さずに `.gitignore` へ入れる。** 一時ディレクトリは他セッションのテストが実行中に
  掴んでいる可能性がある。無視するだけなら誰の作業も壊さない

9. **未コミット差分を「他セッションの進行中作業」と決めつけない（2026-09-03 実害）**:
   作業ツリーの `codex-do.test.mjs` に、実装が存在しない機能のテストだけが入っていた。
   「他セッションが書きかけて止めた」と判断して Codex に実装を委譲したが、**その機能は既に
   main にマージ済み**（PR #239/#244）で、手元のファイルは**マージ済み機能の古いローカルコピー**だった。
   委譲1回分を無駄にし、さらにローカル `main` も古かったため最初の PR が無関係な未マージ2コミットを
   巻き込んだ。**着手前に `git fetch origin main` して `git log origin/main -- <file>` を1回打つ**。
   これだけで「未実装なのか、既にマージ済みで手元が古いだけなのか」が分かる。
   ローカル `main` は共有ツリーでは頻繁に古いので、比較は必ず `origin/main` に対して行う。

## ⚠️ 2026-09-06 追記: 自分が切ったブランチも乗っ取られる／夜間バッチのツールが巻き添えで戻る

`~/Downloads/orgiast-claude-rules` を clean にして `sync-main`(origin/main 追跡) を切った**その同一ターン中に**、
別セッションが `sync-main` へ5コミット重ねた（うち2件はコミットメッセージが
`警告: 未知のドメイン索引を無視します: index/shared.md` と `@` ＝ 明らかな誤コミット）。
結果 HEAD が origin/main から分岐し、`git pull --ff-only` が `Not possible to fast-forward` で失敗。
**マージ済みの修正が「夜間バッチが実際に読むツリー」に入っていない状態が再発した。**

さらに危険なのは `git checkout -- tools/` の副作用。暫定パッチを外して pull する段取りだったが、
pull が失敗したため**保護だけが消えて古いツールが残る**という最悪の中間状態になった。
`checkout -- ` と `pull` は原子的でない。

**How to apply:**
- **共有ツリーでは「ブランチを切って自分のものにする」が成立しない。** 名前を変えても他セッションが乗る。
- 夜間バッチ等の定期実行が読むツリーへ修正を届けるときは、ブランチ操作ではなく
  **`git show <merge commit>:<path> > <path>` で必要なファイルだけ上書きし、その場で実挙動を検証する**。
  ブランチが分岐していても、他セッションのコミットに触らずに効く。
- **`checkout -- ` で保護を外す前に pull が ff 可能かを先に確かめる**（`git merge-base --is-ancestor`）。
  外してから失敗すると無防備な時間が生まれる。
- 恒久策は「定期実行専用の clean checkout を用意し、セッションが触るツリーと分離する」。
  → 未実施。[[feedback_verifier_blind_to_whole_category_deletion]] の再発経路がここ。

## 追記 2026-09-11: 無人の自動修復ループも「並行セッション」扱いで着手前チェックが要る

夜間バッチが groq の日次レート制限429を一時的429と誤認し数時間停滞する問題を調査・Codexへ修正委譲(PR #340)したところ、
**着手前に確認していなかった**別PR(#344, 無人の`nightly-health`自動修復ループが自分で検知して出した閉ループPR)が
既に main に**同じ根本原因へ独自の実装で**対応済みだった。`git merge origin/main` でコンフリクトして初めて気付き、
PR #340 はクローズ・重複を避けて main 側の実装に「事前スキップ」だけ足す小PR(#362)に切り替えた。
Codex実行1回分(約13分)が丸ごと無駄になった。

**How to apply**: 症状を調査して修正着手する前に、対象ファイルで
`git log origin/main --oneline -10 -- <対象ファイル>` を1回打つ。他の**人間セッション**だけでなく、
**無人の自動修復ループ(nightly-health等)も既に同じ症状を検知して先に直している**ことがある——
症状の説明文(エラーメッセージ・ログの特徴的な文字列)で `git log --all --grep` するとなお確実。

## 追記 2026-09-10: 完成したツールが「wip 退避」コミットに埋もれて10日間失われていた

上の「編集→即commit」を守らなかった実害。2026-08-30 に作った `tools/gdoc-update.mjs`（既存 Google Doc の
本文を URL 据え置きで差し替える164行のツール。当日実測で動作確認済み）が **origin/main に入らないまま**、
共有ツリーの未コミット作業を退避する自動処理に吸われ、`0531d03 wip: 共有ツリーの未コミット作業を main 同期前に退避`
と `4c23081 wip: feat/pc-hardware-spec の未コミット作業を退避` の中にだけ残る状態になっていた。

**気付けなかった理由**: memory (`reference-gdoc-update-tool`) が「このツールを使え」と書いていたため、
使う側は実体の有無を疑わない。10日後に呼び出して `MODULE_NOT_FOUND` で初めて発覚し、その間に
「新規 Doc を作って URL を貼り直す」という**禁止したはずの user 手作業へ逆戻り**していた。

**How to apply**:
- **memory がファイルパスを指している時は、使う前に実在を確認する**（`ls` 1回）。無ければ消えたと決めず、次で探す。
- 消えたファイルの捜索は `git log --oneline --all --diff-filter=AD -- '*<名前>*'` → 出てきた wip コミットから
  `git show <sha>:<path> > <path>` で復元できる。**wip 退避コミットは墓場ではなく回収可能な保管庫**。
- 復元したら**その場で origin/main へ入れる**（本件は PR #337 でマージ）。作業ツリーに置いたままにすると同じことが起きる。
- 逆向きの予防として、**ツールを1本作ったらテストの有無に関わらず即 commit + push** する。
  「あとで PR にまとめる」は共有ツリーでは消滅と同義。

## 追記 2026-09-16: `git add <パス>` しても、裸の `git commit` / `--amend` は index 全体を確定させる

上の「commit する時もファイルを明示指定する」を**守ったつもりで2回踏んだ**罠。`git add -A` は使っていない。

`git add tools/codex-do.mjs` と1ファイルだけ明示 stage して `git commit -F msg` を打ったところ、
**別セッションが先に stage 済みだった `tools/negative-claim-gate.mjs` / `tools/stop-gate-runner.mjs` が同じコミットに入った**。
`git add` は index に足すだけで、`git commit` は**パススペックが無ければ index 全体**を確定させるため。
復旧後に `git commit --amend -F msg`（パススペック無し）を打って**同じ巻き込みを再発させた**。

**How to apply**:
- 共有ツリーでは **`git commit -F <msg> -- <パス>` の形でしか commit しない**。`--` 以降を書くと index を迂回して
  作業ツリーの当該パスだけが commit され、**他セッションの stage 状態はそのまま維持される**（実測で確認）。
- `--amend` も同様にパススペックが要る。付け忘れると index 全体が再び入る。
- **commit したら必ず `git show --stat --format="" HEAD` でファイル一覧を読む**。「1ファイルのつもり」が3ファイルでも
  exit 0 で何も警告されない。件数ではなくファイル名を見ること。
- 巻き込んだ時の復旧: `git reset --soft HEAD~<n>` → `git restore --staged <自分のパス>` で
  **他セッション分だけが staged の元の状態に戻る** → `git commit -F <msg> -- <自分のパス>` で入れ直す。
  相手の作業を worktree から消さずに戻せる。
- 同一ファイルに他セッションの未コミット作業が同居している場合は**分離できない**。その時は諦めて commit し、
  **コミットメッセージに「別セッションの○○作業が同居しており分離不能」と明記する**（黙って混ぜない）。

## 追記 2026-10-01: 「コミット済みなら失われない」は**嘘**。push しない限りブランチごと孤立する

上の 2026-08-26 節にある「コミット済みなら成果は origin に残るので失われない」は、**push していれば**の話。
今回、共有ツリーの他セッションのブランチ上に `git commit -F msg -- <パス>` で正しく積んだコミット
（`c138768`、指標の計上バグ修正14ファイル・テスト208 pass）が、**10日後に見たらどのブランチからも到達不能**に
なっていた。`git branch -a --contains <sha>` が**空**、`git branch --show-current` も**空（detached）**。
オブジェクトは生きているので `git log <sha>` では読めるが、放置すれば gc の対象。

**実害**: 3件の修正のうち、429 cooldown は別セッションが後日 `30aed07` で別方式（分窓バケットで429前に落とす）で
根治していたので実質救われたが、**計上バグ修正2件（unrouted 別枠集計 / codex exit code 正規化）は完全に失われていた**。
「コミットしたから完了」と報告した後、現物は消えていた。

**How to apply**:
- 共有ツリーでは **commit だけで安心しない。その場で `git push -u origin <branch>` まで行う**。
  push できない事情（他セッションのブランチに相乗りしている等）があるなら、**`git worktree add` で
  origin/main から専用ツリーを切り、そこに cherry-pick して push + PR する**。これなら共有ツリーに一切触れない。
- 作業の最後に **`git branch -a --contains <自分のsha>`** を打って、**到達可能なブランチ名が1つ以上出ることを確認する**。
  空なら孤立しているので即救出。
- 他セッションのブランチに相乗りして commit するのは、**そのブランチが PR 化されてマージされる保証がある時だけ**。
  無関係な修正を相乗りさせない（相手の PR のノイズにもなる）。
- 救出手順: `git worktree add -b <新ブランチ> <別ディレクトリ> origin/main` → `git cherry-pick <孤立sha>` →
  衝突を解消 → テスト → push → PR。孤立 sha は reflog か、報告に残した sha から拾う
  （**だから完了報告に sha を必ず書く**。書いていなければ探せない）。
