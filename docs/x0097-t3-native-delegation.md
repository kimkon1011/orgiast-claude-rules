# X-0097: T3純正AI委譲とキャッシュ比較

`tools/t3-delegate-task.mjs` は、T3の画面上の親スレッドと、各プロバイダの裏側セッションを分離して管理するMCP stdioサーバーです。MCPツール `delegate_task` は次の分担を固定します。

| 作業 | 純正環境 |
| --- | --- |
| 展示会ブース企画文書 | Gemini CLI |
| イベントプロモ動画 | Claude Code CLI |
| デザイン確認 | Codex CLI |

同じ `parentThreadId` とプロバイダの組み合わせでは同じ `backendSessionId` を返し、画面会話が続いても裏側の純正CLIセッションを継続できます。返却値の `transport` は実行ファイル・再開引数・stdinで渡すタスクを分離しており、呼出側がユーザー管理の純正環境で実行します。

## Claudeに関する境界

Claude Codeは、ユーザーがログイン・管理する純正CLIセッションだけです。このツールはClaude APIを呼ばず、`@anthropic-ai/sdk`、`api.anthropic.com`、`claude-*` APIモデル、自動フォールバックを使用しません。GeminiとCodexについても、このMCPサーバー自身はAPIを呼びません。

## 検証

`compareCacheCost` は、固定コンテキストを毎回全文再読する場合と、裏側セッションを維持する場合について、入力トークン、キャッシュ読取トークン、料金を同じ単価で比較します。単価は検証時点の値を呼出側が明示的に渡すため、変動する価格をコードに固定しません。

```powershell
node --test tools/t3-delegate-task.test.mjs
node tools/t3-delegate-task.mjs
```

MCPクライアントからは改行区切りJSON-RPCで `initialize`、`tools/list`、`tools/call`（`delegate_task`）を呼びます。セッション対応表は既定で `~/.claude/t3-delegate-sessions.json` に保存されます。
