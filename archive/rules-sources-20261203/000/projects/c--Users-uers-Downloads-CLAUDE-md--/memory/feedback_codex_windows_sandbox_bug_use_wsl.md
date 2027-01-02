---
name: feedback-codex-windows-sandbox-bug-use-wsl
description: Codex CLIのWindows版はworkspace-write書き込みが常に拒否される既知バグ。WSL2 Ubuntu上のネイティブLinux版Codexを使うこと
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c5ec89bb-0f35-4280-8fd0-fbb42e9d8f10
  modified: 2026-08-05T11:26:35.020Z
---

# Codex CLI は Windows ネイティブで使わない。WSL2 Ubuntu 経由で使う

**症状**: Windows版 `codex.exe`（npm経由 `C:\Users\uers\AppData\Roaming\npm\codex`）で `codex exec --sandbox workspace-write` を実行すると、`config.toml`のスキーマ・CLIバージョン(0.144.6/0.146.0)・gitリポジトリ有無・日本語パスの有無に関わらず、新規ファイル書き込みが常に拒否される(`patch rejected: writing is blocked by read-only sandbox` / `writing outside of the project` / `blocked by policy` 等、エラーメッセージは実行ごとに変わる)。

**Why**: OpenAI Codex公式リポジトリの既知の未修正バグ([openai/codex#35428](https://github.com/openai/codex/issues/35428)ほか関連issue多数、2026-08-05時点でOpen/未修正)。Windows版サンドボックスは「制限付きトークン」方式で書き込み許可範囲(writable root)を強制する実装だが、"split writable root sets"を安全に処理できず、書き込み不可にフォールバックする。ASCII専用パスの素のgitリポジトリ直下という最小構成でも再現するため、日本語パスやconfig設定が原因ではない。

**How to apply**:
- **Codexでコード実装させる時は必ずWSL2 Ubuntu上のネイティブLinux版Codexを使う**（Landlock/seccompで正しくサンドボックスが機能する、実機確認済み）
- 呼び出しパターン: `wsl -d Ubuntu --cd "<Windowsパス、日本語含みでもOK>" -- codex exec "<プロンプト>"` （`--cd`はWindows形式パスを自動で`/mnt/c/...`に変換してくれる、実機確認済み）
- WSL側のセットアップ(2026-08-05実施済、このPC限定):
  - `wsl --install --no-launch` で Ubuntu 導入(要管理者権限=UAC 1クリックのみ、再起動は不要だった)
  - デフォルトユーザーを root から `kim` に変更(`/etc/wsl.conf` の `[user] default=kim`、sudoers NOPASSWD設定済み)
  - Ubuntu内にNode.js LTSをapt/nodesource経由でネイティブインストール(`/mnt/c/...`のWindows nodeを使うと同じバグを踏むので注意、必ずLinuxネイティブnode/npmであること)
  - `sudo npm install -g @openai/codex@latest` でLinuxネイティブcodex-cliを導入
  - `~/.codex/auth.json` はWindows側(`C:\Users\uers\.codex\auth.json`)からコピーして再ログイン不要にした。`~/.codex/config.toml`はWindows側と同じ`sandbox_mode = "workspace-write"`スキーマでOK(Linux側はこのスキーマで正常動作、Windows版だけがバグっていた)
- Windows版codex.exeは**読み取り専用の調査・レビュー用途**(コード生成させない使い方)でのみ使う。書き込みが要る実装タスクは必ずWSL経由に切り替える
- 次回また同型のエラーが出たら、まずWSL版で再実行して切り分けること(Windows側の再修正を待つ必要はない)

## 索引の要約
- [[feedback_codex_wsl_corrupts_windows_native_modules]] [[feedback_codex_chatgpt_login_not_image_api]]
