---
name: verify-fleet-mail-answer-bad-cwd-and-dry-run-false-exit4
description: fleet-mail の --answer は相手PCの cwd をローカルで存在確認するため他PC宛は常に bad-cwd。--dry-run はビーコン未取得で宛先が必ず exit 4（偽陽性）。codex-do は WSL 実行なので Windows パスの fleet-mail を流せない（2026-10-15 実測）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 6ac0edcd-7c8b-402b-a4c5-bdc6a79f0ca2
  modified: 2026-10-15T08:31:04.964Z
---

**実測（2026-10-15 kim-PC）**
1. `fleet-mail.mjs --answer <mail-question-id>` は relay.cwd（＝質問を出した相手PCの cwd、例 `C:\Users\kimko\...`）を `validExecCwd` でローカルに存在確認するので、他PCからの判断依頼には必ず `bad-cwd（存在する .git 付きディレクトリが必要）` で落ちる。自分の cwd を変えても無駄。
2. `--send --dry-run` はビーコンを取得しないため、実在する宛先（cafe015-PC）でも「宛先 … は完全一致しません。候補: (なし)」exit 4 になる。実送信では解決される。dry-run の exit 4 を「宛先が無い」と読まない。
3. `codex-do.mjs` は WSL で実行されるため、指示内の `node C:/Users/...` は `/mnt/.../rules/C:/Users/...` に解決され MODULE_NOT_FOUND。fleet-mail のような Windows 側の home（~/.claude/fleet-inbox）に依存するツールは Codex に流さず Windows の node で直接叩く。
4. `--send` 直後の「read-back mismatch」は行が作られていても出る。配達の判定は `--sent-status <id>` の deliveredAt だけで行う（`busy` は 30 秒後に再実行）。

**Why:** 今回、cafe015-PC への回答を --answer → codex-do → dry-run と3経路で空振りし、監督ターンを浪費した。

**How to apply:**
- 他PCの判断依頼への回答は最初から `--send --to <from> --kind note --body-file <file> --why "回答: ..."` を使い、質問メールは `--ack` で閉じる。
- 送信は Windows の node で実行し、Codex に委譲しない。
- 恒久修正 TODO: --answer が relay.cwd をローカル検証しないようにする（相手側で検証すべき）。

関連: [[feedback-classifier-coexistence-bash-rules]] [[platform-bash-tmp-differs-from-node-tmp]]
