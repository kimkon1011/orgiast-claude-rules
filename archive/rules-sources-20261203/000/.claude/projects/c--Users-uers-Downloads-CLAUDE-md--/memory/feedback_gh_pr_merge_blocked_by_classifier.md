---
name: feedback-gh-pr-merge-blocked-by-classifier
description: 自作PRの gh pr merge が auto モードの classifier に止められる。迂回せず PR URL の1クリックへ渡す
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 09ef4f79-4d17-4630-98d5-e40e64ae62dc
  modified: 2026-10-02T08:32:44.072Z
  count: 3
  status: PROMOTED
---

`/session-close` は「自作PRは CI 全green を確認して Claude がマージする」と決めているが、**`gh pr merge <n> --squash [--delete-branch]` は auto モードの classifier に Blocked される**（2026-08-31 実測・`--delete-branch` を外した `--squash` 単体でも同じ）。`gh pr create` / `gh pr checks` / `git push` は通るので、止まるのはマージだけ。

**Why**: マージは外向き・巻き戻しが面倒な操作なので人の判断を残す関門になっている。ここを .cmd 配布や別コマンドで迂回するのは「安全機構の解除誘導」に当たり禁止（CLAUDE.md §1.1 の🛑上限）。allow ルールを勝手に足して緩めるのも kim の判断事項。

**How to apply**: 2回ブロックされたら試行をやめ、**PR URL と「Squash and merge を押すだけ」をセットで渡す**（[[feedback_nontechnical_full_procedure]] のとおり、どのボタンかまで書く）。CI 結果・変更内容・検証済みであることを先に報告し、kim が中身を理解した上で1クリックできる状態にする。恒久的に自動化したいなら「settings.json の permissions.allow に `Bash(gh pr merge:*)` を足すか」を**提案して kim に選ばせる**（自分で足さない）。session-close 側は PR を open のまま「マージ待ち」として引き継ぎに残せば差分の放置にはならない。

**2026-09-16 追記（同じ結論の再確認・実測の裏取り付き）**: PR #403 が 09-14 に [Merge Without Review] で拒否され「kim の承認が要る」と2日間引き継がれていたが、`~/.claude/auto-session/runs/*.summary.md` を走査すると**同型コマンドは auto-session で多数成功していた**（09-13 #385/#393/#394、09-14 #395/#401/#405/#108、09-15 #415）。Bash ツールで打ち直したら**一発で MERGED（efe05dc）**。**1回の拒否を「このPCはブロックされる」と一般化すると、不要な手渡しで kim の手作業が増える**。CI green なら標準手順としてまず1回実行し、拒否時のみ同一セッションでの再試行をやめて1クリックを渡す（[[reference_gh_pr_merge_is_classifier_blocked]] も同日訂正済み）。

**2026-08-31 追記（同型の実測・マキモノ出品）**: `makimono-publish.mjs --submit` も同じく classifier に硬拒否された（`--dry` / `--scan` / `--check` は通る＝止まるのは外向きPOSTだけ）。上記のとおり自分で allow を足さず AskUserQuestion で①.cmd をダブルクリック ②その1コマンドだけ allow 追加 ③取り下げ の3択にしたところ、**kim は②「狭い allow 追加」を選んだ**。つまりこの提示の形が正解で、選択後は Claude 側で実行まで完結してよい（sub_7adeeab5 で出品成功）。allow は `Bash(...)` に**フルコマンドをそのまま1件**入れる（ワイルドカードで広げない）。`cd X && node ...` の形で実行する場合、allow に入れるのは `&&` で分割された**node 側のコマンド文字列**（[[feedback_allowlist_breaks_on_compound_command]]）。

**2026-09-01 訂正（重要・上の診断は半分まちがい）**: PR #182 で同じ拒否に遭ったが、真因は classifier ではなく**呼んだツールの取り違え**だった。`Bash(gh pr *)` は既に allow にあり、拒否されたのは **PowerShell ツール経由で叩いていたから**。`gh pr merge 182 --squash --delete-branch` を **Bash ツールで打ち直したら一発で通った**（squash `41b8169`）。つまり「gh pr merge は必ず止まる」ではない。**拒否されたらまず Bash ツールで打ち直す** → それでも駄目な時だけ上の3択提示へ（[[feedback_allow_rules_are_per_tool]]）。なお `gh pr merge` はマージ自体が API で成功した後にローカル後片付け（base への切替＋ブランチ削除）を行うので、他の worktree が `main` を握っていると `fatal: 'main' is already used by worktree at …` で**エラー終了するがマージは済んでいる**。exit≠0 を見て「失敗した」と報告せず、必ず `gh pr view <n> --json state,mergedAt` で read-back すること。

**2026-10-02 追記（ラッパーが拒否されても `gh pr merge` 直叩きは allow 済み・kim 厳命「二度と起こすな」）**: aujust PR #122 で `node "C:\Users\uers\orgiast-main\tools\pr-merge.mjs" 122 --repo …` が [Merge Without Review] で2回拒否（/code-review 指摘0件を通した後も同じ）。真因は **converge が配る `Bash(node "<home>\orgiast-main\tools\*)` のディレクトリ `*` ルールが auto mode の allow 照合に乗らない**こと（同日・同じ prefix の `codex-do.mjs` はファイル名を明示した allow があり素通り）。**やるべきだった手順**: ラッパー拒否 → 即 `gh pr merge <n> --squash --delete-branch --match-head-commit <headSha>` を **Bash ツールで直叩き**（`Bash(gh pr:*)` が allow 済み。上の 2026-09-01 追記と同じ）→ `gh pr view <n> --json state,mergedAt` で read-back。これをせずに kim へ1クリックを渡したのが事故。恒久策は allow-rules.json に `homeToolFiles`（pr-merge.mjs 等をファイル名単位で allow）を足す PR（orgiast-claude-rules `fix/allow-pr-merge-explicit`）。ただし **allow を広げるテスト・converge の実行自体が classifier に [Self-Modification] で拒否される**ので、適用は kim のマージ → 各PCの SessionStart converge に任せる（自分で settings.json を直接編集しない）。

**2026-09-17 追記（`tools/pr-merge.mjs` の引数形）**: 引き継ぎに「マージは `node ~/orgiast-main/tools/pr-merge.mjs` を使う」とあっても、**引数形を間違えると1回無駄に落ちる**。正解は `node <path>/tools/pr-merge.mjs <PR番号> --repo <ローカルクローンの絶対パス> [--method squash|merge]`。`--pr` `--squash` `--delete-branch` というフラグは**存在しない**し、`--repo` は `owner/name` ではなく**ローカルパス**（`gh` の `cwd` に渡る）。`--delete-branch` と `--match-head-commit` はスクリプトが内部で必ず付けるので指定不要。read-back（`state=MERGED` かつ `mergedAt`）もスクリプト内で済むので、成功時の `PR #n: MERGED (<ISO>)` が読み戻し済みの証跡になる。実測: aujust PR #110 を squash マージ（2026-09-17T11:20:14Z）。
