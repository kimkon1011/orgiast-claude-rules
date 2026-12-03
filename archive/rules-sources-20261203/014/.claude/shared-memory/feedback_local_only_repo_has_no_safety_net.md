---
name: feedback-local-only-repo-has-no-safety-net
description: ブース制作アプリのリポジトリには origin が無い。未コミット差分を失うと復元経路が一切ないので、触る前に bundle を取る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 937c381b-b4f3-4646-9b8b-ef9ddf66295e
  modified: 2026-09-02T14:42:24.980Z
---

# `origin` が無いリポジトリでは、未コミット差分は消えたら終わり

2026-09-02、`c:\Users\uers\Downloads\ブース制作アプリ` に着手したところ **`git remote -v` が空**だった。
GAS 本体は clasp で Apps Script に push されているが、**ソース履歴のバックアップ先がどこにも無い**。

その状態で作業ツリーに**未コミットの差分が73件（src だけで477行）**あり、別セッションの成果と
未マージのローカルブランチ `fix/assign-request-links-20260901` が同居していた。
`git checkout` や `git stash` を1回打てば復元不能で消える状態だった。

## How to apply

- **着手前に必ず退避する**。`git diff HEAD > uncommitted.patch` と
  `git bundle create all-refs.bundle --all` の2つを `~/.claude/backups/<repo>-<日時>/` へ置く。
  bundle は worktree の HEAD も含むので、ブランチだけの退避より安全
- **`git bundle verify` の「完全な履歴」表示は動作の証拠にならない**。空ディレクトリへ
  `git clone <bundle>` して、対象ブランチを checkout し、**テストが通るところまで実測**する
- Codex へ委譲するときは指示文に
  **「`git checkout` / `git stash` / `git reset` / `git clean` を絶対に実行しない」**を明記する。
  委譲先は「作業ツリーをきれいにしてから始める」を善意でやりがち
- 他セッションの未コミット差分と自分の変更が同じファイルで混ざったら、**分離して捨てない**。
  ブランチを切ってまとめてコミットし、コミットメッセージで「これは他セッターの作業も含む」と明記する。
  remote が無い以上、捨てた方は取り戻せない
- ソースに社名・スプレッドシートID・Drive フォルダID が埋め込まれているので、
  GitHub へ退避するなら **private 一択**（`orgiast-claude-rules` は public なので同じ扱いにしない）

関連: [[feedback_concurrent_sessions_share_worktree]] [[feedback_search_unmerged_local_branches_first]]
[[project_booth_exec_panel_percase]]
