---
name: feedback-autosession-cwd-is-generic-real-target-is-elsewhere
description: headless auto-session の指示文にある『作業対象は auto-session-tree』は汎用テンプレート。FB-row 系（ブース制作アプリ）の実装先は C:\Users\uers\Downloads\ブース制作アプリ（kimkon1011/booth-production-app）。作業前に台帳と intake --list で現状確認し、done 済みなら再実装しない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 47ee91d0-0651-4578-b8cd-ec759a2372fc
  modified: 2026-10-13T18:24:26.309Z
---

# auto-session の「作業ディレクトリ = auto-session-tree」は当てにしない

2026-10-14 実測。`[headless:auto-session]` の固定規約には
「実際の作業対象リポジトリは C:\Users\uers\.claude\auto-session-tree」と書かれているが、
これは**全タスク共通の汎用テンプレート**で、タスクの実体に応じて読み替える必要がある。

`FB-rowNN-<日時>` 形式のタスク（ブース制作アプリの不具合要望シート由来）の実装先は
**`C:\Users\uers\Downloads\ブース制作アプリ`（`kimkon1011/booth-production-app`, GAS scriptId `1aYHQBPv…`）**。
auto-session-tree は `orgiast-claude-rules` の worktree で、booth のコードは1行も無い。

**Why:** row20 / row21 / row30 の3セッションが、それぞれ同じ「auto-session-tree に無い」
という発見に初手を浪費した。同じ読み替えが毎晩繰り返される。

**How to apply:**
- **台帳のキーは `FB-` 接頭辞なし**（指示文は `FB-row31-202610091728` でも台帳は `row31-202610091728`）。
  接頭辞つきで引くと `(not found)` になるので、**台帳を引くときは `FB-` を外す**
  （`Object.keys().filter(k=>k.includes('row31'))` で確実に拾う）。
- **booth リポジトリの既定ブランチは `origin/master`**（`origin/main` は存在しない。
  `merge-base --is-ancestor <sha> origin/master` で到達判定する）。**GAS scriptId の末尾は `QunTLDdAUqq-pB`**、
  `.clasp.json` の `rootDir` は `src`。ローカル作業ツリーは別ブランチ（例 `auto/20261009-fb-reminder`）を
  チェックアウト中で変更を含まないことがあるため、**作業ツリーの grep だけで「未実装」と判定しない**。
- `FB-row…` タスクを受けたら、最初に次を実行して**現状**を確定してから着手判断する:
  - `node ~/.claude/nightly-repo/tools/booth-feedback-intake.mjs --list --json` → 該当 key が open に無ければシート側 done
  - `node -e "const j=require('C:/Users/uers/.claude/booth-feedback-ledger.json');console.log(j.items['<key>'])"`
    → `lastStatus:"done"` / `closedOnSheet:true` / `resolvedAt` を見る
- done 済みなら**再実装しない**（退行リスクのみ）。差分ゼロなので branch/PR も作らず、
  summary に検証証跡を書いて閉じる。詳細手順は [[feedback-booth-feedback-resolve-api-closes-reinjection-loop]]。
- 本番反映の確認は `clasp -P <tmpdir with .clasp.json (rootDir=".")> pull --versionNumber <N>` で
  デプロイ版そのものを一時ディレクトリへ取得して grep する（`clasp deployments` で現行 N を確認。
  ローカルの src を上書きしない）。[[feedback_booth_drive_cmdqueue_enables_live_verify]]
- 「選定後に完了になったタスクを起動しない」ガードは `2432bd3 (#764)` として origin/main 到達済み。
  再投入が続くように見えても、まずこの fix が入った版の runner で動いているかを疑う。

関連: [[project_booth_app_feedback_and_learning_loop]] [[feedback_booth_stage_push_from_prod_pull]]
