---
name: feedback_hook_fixes_vanish_when_another_session_syncs_the_shared_tree
description: hook が指す共有ツリーは他セッションが同期・リセットするため、未コミットの修正は数時間で消える。main にマージしてもツリーが遅れていれば live にならない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6e2827f5-70df-479b-af47-1864a4ce1f84
  modified: 2026-09-06T14:18:30.622Z
---

**hook の修正を「共有ツリーの未コミット変更」として置くと、他セッションの同期で黙って消える。**

2026-09-06 実測。`~/.claude/settings.json` の hook は
`C:\Users\uers\Downloads\orgiast-claude-rules\tools\...`（= `~/orgiast-claude-rules` への symlink）
を**直接**指している。この共有ツリーは複数セッションが同時に使い、同期やブランチ操作をする。

## 起きたこと

1. 進行質問ゲートの誤爆修正を実装し、**このPCで12/12ケース検証して「稼働中」と報告した**
   （修正は共有ツリーの未コミット変更として置いた）
2. 数時間後に確認したら `tools/stop-gate.mjs` に修正が**0件**。未コミット変更も無し
   ＝他セッションのツリー同期で**上書きされていた**
3. その間このPCでは誤爆率60%の旧版が動いていた

同時に共有ツリーの状態が **48コミット遅れ/未コミット116件 → 8コミット遅れ/37件** に変わっていた。
つまり他セッションが片付けた副作用。悪意ではなく、共有ツリーの正常な運用で起きる。

## もう一つの落とし穴: main にマージしても live にならない

hook はツリーの作業ファイルを実行するので、**main にマージしただけでは何も変わらない**。
ツリーが N コミット遅れていれば、マージ済みの改善は N 個ぶん効いていない。
2026-09-06 時点で8コミット遅れ＝他セッションが入れた改善8件がこのPCで未適用だった。

**Why:** 「テストが緑で、このPCで実測して動いた」までやっても、
**置き場所が共有ツリーの未コミット変更だと永続しない**。
検証の対象に「明日も同じコードが動くか」が入っていなかった。

**How to apply:**
- hook の修正は**必ず main にマージする**。未コミットのまま「稼働中」と報告しない
- マージ後、**ツリーに実際に反映されているかを別途確認する**。確認は
  `grep -c <新しい識別子> tools/<file>` で中身を見る（PR が MERGED でも live とは別）
- 共有ツリーで `git merge origin/main` は**してはいけない**。
  2026-09-06 時点で遅れ8コミットが触る31ファイルと未コミット37ファイルのうち
  **16ファイルが重なっており**、他セッションの作業を壊す
- 安全な復元は**ファイル単位**。`git status --porcelain <file>` が空（=誰も編集していない）
  ファイルだけ `git checkout origin/main -- <file>` で戻す。復元後にテストを流す
- 恒久対策は「clean なファイルだけ main から自動追従させる」自己修復
  （dirty なファイルは他セッションの作業なので触らない）

関連: [[feedback_concurrent_sessions_share_worktree]]
/ [[feedback_never_stop_on_a_question_that_needs_no_authority]]
/ [[feedback_guard_text_extraction_was_blind_in_three_copies]]

## 索引の要約
- hook が指す共有ツリーの未コミット修正は他セッションの同期で消える。main へマージし、ツリーに反映されたか中身で確認する。共有ツリーで merge は禁止(16ファイル競合)、復元は clean なファイル単位で。
