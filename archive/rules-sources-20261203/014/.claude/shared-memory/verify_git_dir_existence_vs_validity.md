---
name: verify-git-dir-existence-vs-validity
description: 「リポジトリ内か」を .git の存在で判定すると、HEAD を持たない空殻 .git を誤って repo とみなす。Windows の existsSync が true でも WSL の git は not a git repository を返し、codex が exit 1 / 出力ゼロで即死する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4c1b45b-46aa-4b16-9da5-5ac188e18351
  modified: 2026-09-22T17:56:22.155Z
---

**`.git` の「存在」と「git がリポジトリとして認識できる実体」は別物。** 空の `.git` ディレクトリ
（`info` だけを持ち `HEAD` が無い）は `fs.existsSync('.git')` が **true** になるが、git 側は
`not a git repository` を返す。

2026-09-23 実測（`codex_empty_output` の真因）:
- `~/.claude/executor-usage.jsonl` の `untrusted_cwd` 行は **cwd が全件 `C:\Users\uers\Downloads\CLAUDE.md配布`**（auto-session の起動ディレクトリ）。`out=0 / status=1 / "Not inside a trusted directory and --skip-git-repo-check was not specified."`
- そのディレクトリの `.git` は `info` だけの空殻。Windows `existsSync` → true / WSL `git rev-parse --show-toplevel` → `not a git repository (or any parent up to mount point /mnt)`
- `codex-do.mjs` の `isInsideGitRepo()` が存在だけで判定していたため「repo 内」と誤判定 → `--skip-git-repo-check` を付けずに codex 起動 → 起動直後に exit 1 / 出力ゼロ。再試行も同じ判定なので必ず失敗し、**1 回の委譲で 2 行**（初回 + escalated）台帳に残る → 24h 窓で数える delegation-health に毎晩再掲

**How to apply:**
1. 「git リポジトリの中か」を判定するときは `.git` の存在ではなく **実体**を見る。
   `.git` がディレクトリなら **`HEAD` の存在**を、gitfile（worktree/submodule）なら
   `gitdir:` の指す先の実在を確認する。修正は `codex-do.mjs` の `isGitDir`（PR #527）。
2. **Windows 側の fs 判定と WSL 側の git 判定は一致しない。** パスが同じでも見え方が違うので、
   片側で判定した結果をそのまま反対側のツール（`wsl --cd` で起動する codex 等）に渡さない。
3. `--skip-git-repo-check` のような「ガードを外すフラグ」は、ガードの判定が境界を跨ぐときは
   **付ける側に倒す**。付け忘れの代償（即死・出力ゼロ）の方が大きい。
4. 台帳の `out=0` 行を診断するときは **`cwd` フィールドを必ず見る**。同じ症状でも cwd が全件同じなら、
   プロンプトやモデルではなく**そのディレクトリ固有の前処理**が原因。

関連: [[project_delegation_health_self_heal_loop]] [[verify_delegation_health_id_repeats_from_legacy_rows]]
[[feedback_delegation_paths_fail_silently]]
