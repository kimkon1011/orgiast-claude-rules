---
name: vscode-extension-verify-via-output-logs
description: 自作 VSCode 拡張の動作検証は Output チャンネルのログファイル(%APPDATA%\Code\logs\<本体起動時刻>\windowN\exthost\output_logging_*\)を読む。当日日付の logs ディレクトリは CLI 実行分で window が無い。未信頼フォルダの新規ウィンドウでは拡張が起動しない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 35f2b631-ddf4-4f1c-a3ff-036c13acada8
  modified: 2026-09-09T23:59:38.343Z
---

VSCode 拡張の挙動を Claude 側で検証するときは、拡張が `OutputChannel.appendLine` した内容を **ログファイル**で読む: `%APPDATA%\Code\logs\<VSCode本体の起動時刻>\window<N>\exthost\output_logging_<時刻>\<n>-<チャンネル名>.log`。exthost.log には `ExtensionService#_doActivateExtension <id>, activationEvent: '...'` が残り、起動したか・何がトリガかが分かる。

**Why:** 2026-09-10、`claude agents --json` の name はタブ改名を反映せず、セッション数も再読み込みで揺れて検証にならなかった。ログファイルだけが「3 タブ作成・改名成功」「起動直後の 1 回目は 5 秒で打ち切り」を確定させた。

**How to apply:**
- logs 直下を日付でソートすると当日ディレクトリが並ぶが、`window*` を持たないものは `code --list-extensions` 等の CLI 実行分。ウィンドウのログは **本体を起動した日** のディレクトリ（例: 9/7 起動なら `20260907T…`）にあり、window 番号は再読み込みで変わり得るので全 windowN を見る。
- 新規ウィンドウで検証するフォルダは **既に信頼済みの親フォルダの配下**に作る。Downloads 直下の新規フォルダは Restricted Mode になり exthost.log が 0 バイトのまま（Claude Code 拡張は `untrustedWorkspaces.supported: false`）。信頼ダイアログを Claude が代行しないこと。
- 検証で開いたウィンドウを閉じるのは **タイトルで選んで WM_CLOSE**（user32 `EnumWindows` でタイトルに検証フォルダ名を含む窓だけ `PostMessage(h, 0x0010)`）。`Get-Process Code` の MainWindowTitle/`CloseMainWindow()` は VSCode の複数窓が 1 プロセスに見え、別の窓（kim の作業窓になり得る）を掴む（2026-09-10 に検証窓が閉じず残った）。作ったフォルダは閉じた後に消す。
- 起動経路の検証には「Claude Code のタブが 0 個の新規ウィンドウ」が必要で、URI 経路の成功（既存タブあり）とは別条件。両方を確認する。
