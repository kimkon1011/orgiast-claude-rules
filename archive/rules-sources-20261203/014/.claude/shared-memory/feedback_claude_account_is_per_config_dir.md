---
name: feedback-claude-account-is-per-config-dir
description: Claude Code のログインアカウントは config dir 単位（~/.claude/.credentials.json）。CLI に --account は無く CLAUDE_CONFIG_DIR で切り替える。自動起動したセッションは親と同じアカウントになる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 835ae155-ae86-438a-ae94-e0841aaf8f55
  modified: 2026-08-30T11:07:09.386Z
---

**Claude Code の「どのアカウントで開くか」は config dir で決まる**（2026-08-30 実測）。

- 資格情報は **config dir の中のファイル** `~/.claude/.credentials.json`。Windows 資格情報マネージャではない。
  → **config dir を分ければアカウントも分かれる**。
- CLI に `--account` / `--login-as` のようなフラグは**無い**。切り替えは環境変数 `CLAUDE_CONFIG_DIR`（claude.exe 内に32箇所の参照）。
- 今ログイン中のアカウントは `~/.claude.json` の `oauthAccount.emailAddress` で読める（このPCは **kim@orgiast.jp** / org オージャスト。
  seisaku-team@orgiast.jp の資格情報は入っていないので、このPCで誤って別アカウントで開くことは起こらない）。
- `tools/next-session-launch.mjs` の env サニタイズは `CLAUDE*` を落とすが **`CLAUDE_CONFIG_DIR` と `CLAUDE_CLI_PATH` だけは残す**設計。
  つまり**自動起動した次セッションは、閉じたセッションと同じアカウント**になる。ここを落とすとアカウントが勝手に既定へ戻るので消さないこと。
- VSCode 拡張経路のアカウントは拡張の secure storage 側で、外部からは選べない（＝そのウィンドウのログインに従う）。

**実装済み（2026-08-31 / PR #189）**: ランチャーは起動ログに必ずアカウントを出す。
terminal 経路は末尾に `/ account=<email>`、VSCode 経路は案内の最終行 `account: <email>`。
`~/.claude/next-session-launch.json` の `configDir`（`~` 展開可）→ env `CLAUDE_CONFIG_DIR` → `~/.claude` の順で解決し、
state 由来のときだけ子プロセスの `CLAUDE_CONFIG_DIR` を上書きする。読めなければ `account=不明(<パス>)` を出すだけで**起動は止めない**。

🔴 **`configDir` は terminal 経路でしか効かない**。VSCode 拡張はアカウントを拡張自身のログイン(secure storage)で決めるので、
config dir から読んだメールを拡張経路で断定すると**当たっている保証のない値を成功ログに書く**ことになる。
そのため拡張経路は `account=<email>(参考: 実際は VSCode ウィンドウのログイン)` と参考値であることを明示し、
`configDir` 指定時は「効きません／`--target terminal` を使え」と警告する。
**効かない指定を黙って無視すると「固定したつもり」の事故になる**——これが今回いちばん危なかった点で、
Codex の実装は仕様どおりだったが、この経路差を知らないと嘘のログを出すコードになっていた。

**How to apply:** 機体や案件でアカウントを分けたいときは、アカウントごとに config dir を用意して
`CLAUDE_CONFIG_DIR` を指定して起動する（自動起動で固定するなら `configDir` ＋ `--target terminal`）。

関連: [[feedback_autolaunch_next_session]] [[feedback_account_ownership_per_resource]]
