---
name: feedback-commit-before-session-ends
description: 共有ツリーの成果は同一ターン内でPRまで通す。未コミット・ローカルコミットのまま閉じると他セッションに消される
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1af73cee-e0d4-47a0-b944-b3ba04fce341
  modified: 2026-09-11T23:57:22.582Z
  count: 2
  critical: true
  status: PROMOTE
---

`~/orgiast-claude-rules`（= `~/orgiast-main` / `~/Downloads/orgiast-claude-rules` は同一の junction）は
**複数セッションが同時に触る共有ツリー**。ここでの成果は、作った同じターンのうちに
**ブランチを切って push → PR → マージ**まで通す。未コミットもローカルコミットも安全ではない。

**Why:** 同一セッションで2回消えた（2026-09-01 / 2026-09-06 の作業が 09-12 に消失）。
- 未追跡で置いた実装5本（`negative-claim-gate.mjs` 等）が作業ツリーから消えた。
  別セッションが `stash@{0}` に退避していたので `git show 'stash@{0}^3:<path>'` で復元できた。
- ローカルコミット `902eb35`（Genspark 組み込み）はブランチが進んで**歴史から外れた**。
  `git reflog --all | grep <件名>` で見つけて復元できた。
- さらに `settings.json`（リポジトリ外）のフック登録だけが残り、**存在しないファイルを指す**状態になっていた。
  リポジトリ内の消失は、リポジトリ外の設定と静かに不整合を起こす。

**How to apply:**
- 共有ツリーで作ったら、そのターン内に PR → `gh pr checks` 全green → `gh pr merge --squash --delete-branch`。
- 消えたと気づいた時の復旧順: ①`git stash list` → `git show 'stash@{N}^3:<path>'`（未追跡は `^3`）
  ②`git reflog --all | grep <件名>` → `git show <sha>:<path>` ③無ければ仕様書から作り直す。
- **失われた版を作業ツリーへ丸ごと上書きしない。** 復元は「消えた分だけを現行版に足す」。
  実害: `git show <sha>:tools/llm-ask.mjs > tools/llm-ask.mjs` で戻したら、
  他セッションが後から足した `--category` ルーティング・`COST_PER_MILLION` を巻き戻していた
  （`git diff` の `-` 行を見て気づき `git checkout HEAD --` で復旧）。復元後は必ず `git diff` の削除行を読む。
- リポジトリ外（`settings.json` 等）からリポジトリ内のファイルを参照する登録をしたら、
  その参照先が**コミット済みであること**を登録と同時に確かめる。

関連: [[feedback-concurrent-sessions-share-worktree]] [[feedback-verify-before-done]]
