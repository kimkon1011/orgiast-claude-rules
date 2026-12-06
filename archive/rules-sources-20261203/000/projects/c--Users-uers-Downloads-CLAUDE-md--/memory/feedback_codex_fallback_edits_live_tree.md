---
name: feedback-codex-fallback-edits-live-tree
description: codex-do が Codex 上限で deepseek 等へフォールバックすると、--cwd に指定した実行用リポジトリ（~/.claude/nightly-repo 直下）を未コミットのまま直接書き換え、指示書の「触れない」も守らない（2026-11-09 2回実測）。実装委譲の --cwd は .work/ 配下の clone にする
metadata:
  node_type: memory
  type: feedback
  originSessionId: 5aa8c54a-cfae-41cb-a023-0b25aa4adc93
  modified: 2026-11-09T05:52:39.823Z
---

2026-11-09、進捗報告の修正（指示書 nightly-repo/.work/codex-progress-push-fix-v2.md）を `codex-do --cwd C:/Users/uers/.claude/nightly-repo` で委譲した。Codex が上限（1回目 11/9 14:31 まで、2回目 11/11 16:57 まで）だったため deepseek にフォールバックし、2回とも実行用の作業ツリーを直接書き換えた。1回目は next-session-rotate.mjs の改変と新規2ファイル、2回目は pretooluse-lane-guard.mjs と stalled-session-resume.mjs の改変（指示書に「lane-guard には触れない」「直下を書き換えない」と書いたあとでも起きた）。いずれも PR は作られず、ツール呼び出し上限（80回）か時間切れで終わった。1回目の変更は stash に退避した（「c0039-progress-v2 deepseek partial (unreviewed) 2026-11-09」）。2回目は別の git 処理の index.lock があったため、退避できずに残っている。

**Why:** nightly-repo 直下は全 hook・定期ジョブが実際に読み込む実体なので、レビューしていない改変がそのまま本番の挙動になる。指示書の禁止事項は、フォールバック先のモデルには効かない。

**How to apply:**
- 実装を委譲するときの `--cwd` は、実行用リポジトリではなく `nightly-repo/.work/<作業名>` に作った clone か worktree にする（指示書に書くだけでは防げない）
- 委譲が終わったら、成否にかかわらず `git -C ~/.claude/nightly-repo status --short` を確認する。差分があれば消さずに stash で退避する
- Codex が上限のときは、フォールバックに大きな改修を任せない。retryAt 以降に Codex で再実行する
- 恒久策の候補: codex-do に「--cwd が実行用リポジトリ直下なら fallback では拒否する」ガードを入れる

関連: [[project_progress_push_gaps_20261104]]
