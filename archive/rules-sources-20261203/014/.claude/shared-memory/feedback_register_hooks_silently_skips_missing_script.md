---
name: feedback-register-hooks-silently-skips-missing-script
description: hook の実体は配布リポ tools/ に置く。共有ツリーの古い register-hooks.mjs は未登録を無言でスキップするので、登録後は settings.json を構造 read-back する
metadata:
  type: feedback
---

`register-hooks.mjs` の `add()` は **「そのスクリプトが配布リポ `orgiast-claude-rules/tools/` に実在するか」**
を見て、無ければ登録をスキップする。**hook の実体は必ず配布リポの `tools/` に置くこと**
（settings.json 上のコマンドパスが `orgiast-main/tools/...` を指す既存 hook があるので紛らわしいが、
存在チェックは配布リポ側を見る。`orgiast-main/tools/` に置くと登録されない）。

**実害 2026-09-17**: 新 hook を `orgiast-main/tools/` に置いて登録行を足したら、
コンソールは `[OK] settings.json(hook 2件追加)` と出て settings.json の mtime とバックアップも更新されたのに、
**当該 hook は1件も入っていなかった**（「2件」は同時に走った別 hook の分）。

**ただし真因は stale base だった**: `origin/main` の register-hooks.mjs には
`[skip] <name> — repo/tools に実ファイルが無いため未登録` という警告と専用テストが**既にある**。
無言だったのは、共有ツリーが古いブランチ(`fix/negative-claim-gate-restore-v2`)に居座っていて
**古い register-hooks.mjs を実行していた**から。[[feedback-codex-stale-base-reverts-merged-work]] と同じ型。

**How to apply**:
1. 配布リポの tools を触る前に `git log --oneline -1 HEAD` と `origin/main` を比べる。
   ズレていたら `git worktree add <tmp> -b <branch> origin/main` で独立ツリーを切る。
   共有ツリーは他セッションの変更で常時 dirty なので、そこでコミットしない。
2. hook 実体は配布リポ `tools/` に置く。
3. 登録後は**構造で read-back**する（grep ではなく JSON.parse）。成功メッセージの件数は
   「今回の実行の総数」であって自分の hook の数ではなく、mtime とバックアップの更新も証拠にならない:
   ```bash
   node -e "const o=JSON.parse(require('fs').readFileSync('C:/Users/uers/.claude/settings.json','utf8'));for(const ev of ['SessionStart','UserPromptSubmit'])console.log(ev,(o.hooks[ev]||[]).flatMap(g=>g.hooks||[]).filter(h=>String(h.command).includes('<名前>')).length)"
   ```
4. 実行前後で各イベントの hook 件数を控え、**減っていない**ことも見る。

[[verify-readback-after-write]] [[project-session-claim-collision-hook]]
