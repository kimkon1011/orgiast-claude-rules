---
name: feedback-nightly-jobs-run-from-a-separate-synced-checkout
description: 夜間バッチは ~/.claude/nightly-repo（origin/main を毎回 reset --hard）から動く。作業ツリーを直しても push しない限り夜間には反映されない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 26a96479-b179-4d6d-abf2-dee8871a7cfc
  modified: 2026-10-09T14:12:57.971Z
  count: 2
---

**夜間バッチの中身を直したら、push するまで夜間には反映されない。作業ツリーの状態を見て「直した」と言わないこと。**

`tools/nightly-bootstrap.ps1` は `$repo = ~/.claude/nightly-repo` を対象に、実行のたび
`git fetch origin main` → **`git reset --hard origin/main`** → **`git clean -qfd`** を回してから
`-Target` のスクリプトを実行する。つまり夜間に走るのは**常に origin/main の版**であり、
`Downloads/orgiast-claude-rules` の作業ツリーの変更・未追跡ファイルは**一切効かない**。

2026-09-05 実害: `nightly-batch.ps1` の ai-news-triage ステップを直したつもりだったが、
**そのステップ自体がブロックごと未コミット**で、origin/main には存在しなかった。
提案が45件・9日滞留していた真因は「confidence が high 固定」ではなく
**ステップが一度も実行されていなかった**こと。03:00 のログにステップ名が無いことで判明した。
作業ツリーの `nightly-batch.ps1` だけ読んで原因を断定したのが誤り。

**How to apply:**
- 夜間ジョブの挙動を調べるときは、作業ツリーではなく **`git show origin/main:<path>`** か
  `~/.claude/nightly-repo` の実体を読む。両者は日常的に食い違う。
- 「このステップが動いていない」と疑ったら、まず**その夜のログにステップ名が出ているか**を見る。
  出ていなければ設定ではなく**存在しない**可能性が高い。
- 作業ツリーは `reset --hard` の対象外なので、そこに置いたツールは**スケジュールタスクから
  絶対パスで直接叩けば動く**。他人の未完成機能を巻き込んで出荷したくない時はこの手が使える
  （ただし所有者が本体を出荷したら二重実行になるので、その旨を記録に残す）。
- 逆に、自分の新規ツールを永続化・全PC共有したいなら PR を出して main に入れる。

関連: [[feedback_scheduled_task_multi_action_piggyback]] [[feedback_concurrent_sessions_share_worktree]]

## 追記 2026-09-14: 「今夜の失敗ログ」は昨夜の版のもの — 夜間実行中にマージした修正は翌晩まで反映されない

`~/.claude/ai-news-triage-failures.jsonl` の末尾が今朝 03:13〜03:27 JST の失敗で埋まっていたため
「修正（#397）が効いていない」と読みかけたが、**#397 のマージは 03:20:57 で、夜間バッチの開始は 03:03**。
nightly-repo は実行開始時に `reset --hard origin/main` するので、その夜は**旧版**で走っていた。
見分け方は**失敗レコードのキー**: #397 で `provider` を足したので、`provider` が無い行＝旧版の産物。

**How to apply**: 夜間ジョブの失敗ログを見て「修正が効いていない」と判断する前に、
①そのコミットのマージ時刻 ②その夜のバッチ開始時刻（`~/.claude/logs/nightly-batch-<date>.log` の先頭行）
③**ログの行が新コードのキーを持っているか** の3つを突き合わせる。マージが実行開始より後なら、
そのログは修正前の証拠であって反証ではない。修正の効果測定は**翌晩**が初回になる。

## 追記 2026-10-09: 逆パターン — スケジュールタスクが Downloads 作業クローンを直叩きしていて、ハブが5日古いまま配られた

`OrgiastHubPush`（毎日 2:40、Drive ハブ claude-common-rules へ push）の Actions が
`C:\Users\uers\Downloads\orgiast-claude-rules\tools\hub-push.mjs` を絶対パスで指していた。
その作業クローンは fix ブランチの 2026-10-04 版で origin/main から 130 コミット遅れ。
毎晩 `version=11->11 unchanged` が exit 0 で出続け、cr@ の PC が `/rules-sync` で
「ハブ(10-04) < 手元(10-09)」の逆転を検出するまで気付かなかった。
さらに `hub-push.mjs` 自体が ONBOARDING.md を `Downloads/CLAUDE.md配布/ONBOARDING.md`
（git 管理外・2026-08-06 版）に**ハードコード**していたので、同期クローンへ付け替えてもその1本だけは古いままだった。

**How to apply:**
- 新しいスケジュールタスクを登録するときは、スクリプトパスを **`~/.claude/nightly-repo` 配下に解決**させる
  （`resolve-synced-repo.ps1`）。Downloads の作業クローンを指すタスクは「動いているように見えて数日前の版を配る」。
- `Get-ScheduledTask | % Actions` で**全タスクの実行パスを棚卸し**し、`Downloads\` を含むものは要修正。
- 配布ツールの中の `C:/Users/uers/...` 固定パスは禁止。リポジトリ相対（`join(repo, ...)`）にする。
- ハブの鮮度は「exit 0」や「unchanged」では分からない。**ハブ manifest の updatedAt と origin/main の最終コミット日**を突き合わせる。
