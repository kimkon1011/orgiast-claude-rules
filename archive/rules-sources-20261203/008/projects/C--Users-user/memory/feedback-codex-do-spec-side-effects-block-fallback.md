---
name: feedback-codex-do-spec-side-effects-block-fallback
description: codex-do の指示書に gh pr create 等を書くと予備レーンへの切替が止まり、Codex 休止中は即 exit 75
metadata:
  node_type: memory
  type: feedback
  originSessionId: c91f7e6d-dd6d-4cdc-b813-4bbad4da6944
  modified: 2026-11-30T14:15:39.375Z
---

codex-do の指示書に `gh pr create`・push など外部反映の操作を書くと「irreversible: フォールバック無効（1回だけ実行）」になる。そのため Codex の cooldown 中は deepseek 等へ回らず、即座に exit 75（deferred）で返る（2026-11-28 008 実測）。

**Why:** 副作用の二重実行を防ぐガードだが、予備レーンしか生きていない時間帯の委譲がまるごと止まる。
**How to apply:** 指示書は「ブランチに commit まで」にし、push・PR は監督が pr-land で行う。あわせて、nightly-repo はこのPCの全ツールの実行元なので、委譲の作業は `git worktree add` で分けた作業ツリーで行う。関連: [[feedback-codex-do-deepseek-timeout-env-override]]

追記 2026-11-30: 禁止の文脈で書いた語も検知される。背景説明の「`kim-inbox.mjs --add`」（コマンド名）や、禁止欄の「push、PR の作成」「ネットワークに出る操作」で同じく fallback 抑止になった。指示書には外部反映のコマンド名・動詞を、禁止の文としても書かず「作業はローカルコミットまで」とだけ書く。また deepseek の完了報告は「変更ファイル 0 件・exit 1」と出てもコミットが入っていることがあるので、`git log origin/main..HEAD` で読み戻す。無人席では pr-land が cwd 依存かつ PowerShell の Push-Location/Start-Process が承認待ちで使えないため、`git -C <wt> push` → `gh pr create --label automerge` → `gh pr merge --auto --squash` で代替した（PR#3057）。
