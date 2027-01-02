---
name: feedback-mcp-connected-is-not-proof-of-working-tool
description: MCP の ✔ Connected はツールが動く証拠にならない。設定変更もセッション再起動まで効かない。検証は stdio を自前で叩く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 33e85180-544a-4c8b-86c2-9ee66ac58a84
  modified: 2026-08-30T09:57:33.607Z
---

**`claude mcp list` の ✔ Connected も `claude mcp get` の内容も、そのツールが動く証拠にならない。** 実叩きするまで「直った」と言わない。

**Why:** MCP サーバは「起動してハンドシェイクに応答する」だけで Connected になる。ツール本体がサーバのさらに子プロセス／外部APIなら、その故障は接続時には一切現れず、`tools/call` した瞬間に初めて出る。2026-08-30 の gemini-cli では **3層が独立に壊れていて、全部 Connected のまま**だった: ①子プロセス起動（Windows の `spawn("x")` は `x.cmd` を起動できない → ENOENT。`.cmd` を直接指定すると今度は Node の CVE-2024-27980 対策で EINVAL） ②認証（設定スキーマ移行でキーが読まれない／その認証方式自体が提供元で廃止） ③APIプランの日次クォータ。①だけ直しても②で、②まで直しても③で止まる。

さらに **セッション中に MCP 設定を書き換えても、走っているサーバプロセスは旧設定のまま**。同一セッションの `mcp__*` は古いサーバに届き続ける（`claude mcp list` が旧コマンド・直後の `claude mcp get` が新コマンドを返す食い違いを実測）。反映には Claude Code 再起動が要る。

**How to apply:**
1. 完了条件を「connected になる」ではなく **「各ツールを1回叩いて実応答を得る」** で書く。
2. セッション内で検証したいなら **stdio を自前で叩く**。`node <server.mjs>` を spawn して1行1 JSON で
   `initialize` → `tools/list` → `tools/call` を順に送る（30行程度のハーネスで足りる。再起動を待たずに済む）。
3. **エラー文言を額面で読まない。** 「timeout」は真因ではないことが多い。429 を受けた CLI がバックオフ再試行を
   続けると、ラッパーのタイムアウト値まで戻らず `timeout after Ns` としか返らない——実体はクォータ超過で、
   しかも待つ間に枠を焼く。**子プロセスの stderr を捨てる実装は真因を消す**ので、切り分け時は必ず stderr を読む。
4. ラッパーは **中間CLIを噛ませず REST を直接叩く方が壊れにくい**。CLI 経由は「実行ファイル形式・作業ディレクトリの
   信頼ゲート・CLI が内部で選ぶモデル」という自分の管轄外の失敗要因を3つ抱え込む。
5. 直したら **自動修復/セットアップ側の登録先も同時に直す**。片方だけだと次の巡回で壊れた版に戻される。

[[feedback-delegation-paths-fail-silently]] [[feedback-execute-verify-before-done]] [[feedback-node-cannot-execfile-cmd-on-windows]] [[project-gemini-cli-integration]]
