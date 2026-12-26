---
name: feedback-delegation-paths-fail-silently
description: 委譲経路(安いAIのAPIキー・Codex)は「エラーを出さずに使えない」状態になる。導入済み判定でなく実際に動くかを検証する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6d8d11ff-f653-4ba1-ae56-85457ca7fad5
  modified: 2026-08-26T04:22:13.464Z
  count: 2
---

各PCに配った委譲経路は、**エラーを出さずに機能停止する**。2026-08-19 に別アカウントPC2台の実報告から実害2件を特定した。

1. **`~/.claude/*.env` の UTF-8 BOM で全APIキーが「未設定」判定**になっていた。1行目が `﻿GROQ_API_KEY=` になり `line.startsWith('GROQ_API_KEY='***REDACTED***` が外れる。Groq/OpenRouter/DeepSeek/Mistral/Manus が丸ごと無効＝**安いAI委譲が全滅**していたのに、ログ上は「キーが無いので使えません」ですらなく静かにスキップ。BOM除去で復活。
2. **Windows ネイティブ codex は read-only サンドボックス固定でファイルを書けない**（openai/codex#35428）。`codex --version` は通るので採用チェックが ✅ を出し、実装の主経路（定額枠）が死んでいることに誰も気づけなかった。回避フラグ `--dangerously-bypass-approvals-and-sandbox` は classifier が正当にブロックする＝迂回しない。正解は WSL 経路（[[feedback_codex_windows_sandbox_bug_use_wsl]]）。
3. 派生: **`wsl.exe -d "Ubuntu" -- codex --version` は cmd.exe 経由で引用符が壊れ必ず失敗する**。実際に WSL で Codex を動かしているPCで 🚨 誤検知が出た。`execFileSync('wsl.exe',['-d',distro,'--',...])` の配列渡し（shellを介さない）にする。
4. 派生: Codex セッション台帳が WSL 内 (`\wsl$\<distro>\home\*\.codex\sessions`) を見ておらず、WSL利用PCの委譲率が過少計上され不当に🚨が出ていた。
5. **逆方向の誤判定も起きる: プローブがタイムアウトすると「導入済み」を「🚨 未導入」と報告し、不要な手作業を人間に投げる。** 2026-08-19、kim-PC に WSL codex 0.146.0 と gemini-cli 0.55.1 が入っているのに両方 未導入 と投稿され、「手動で `npm i -g` してください」まで依頼していた。真因はコードの世代差ではなく **15秒のプローブ timeout**（旧版/現行版の検出ロジック diff は空、timeout を 800ms に落とすと ✅→🚨 に反転して再現）。SessionStart 直後は onboarding-sync が npm/git/network を回していて I/O 競合し、WSL コールドブートは 15s を容易に超える（warm は 0.2s）。さらに自動修復の `npm i -g` も同じ15秒制限下で走るため**構造的に必ず失敗**し、「導入失敗→手動で」という誤った人手タスクが確定的に生成されていた。加えてフック側 `timeout: 30` に対し実測 31秒＝レポート投稿前に殺されうる設定だった。

**Why(追加):** 「応答が無い」は「存在しない」ではない。プローブ失敗を一律 false に畳むと、**遅い環境ほど誤って未導入と判定され、最も忙しい人に最も無駄な手作業が飛ぶ**。§1.1（手作業を極限まで減らす）に照らすと、誤検知による手作業依頼は単なるバグではなく最上位ルール違反。

**How to apply(追加):**
- 外部プローブの失敗は必ず **notfound / timeout / error に分類**する。`catch { return false }` で畳まない。
- **timeout は「無い」と解釈しない。**「判定不能・次回再判定」として扱い、**自動インストールを開始せず、人間へタスクも積まない**。
- 実行せずに存在確認できるフォールバックを併走させる（npm bin の `.cmd` / `npm root -g` / WSL `command -v`）。
- インストール等の重い処理を短い timeout の中でインライン実行しない（detached にする）。
- 定期実行される診断は **全体デッドライン**を持ち、超過時も「判定不能」付きでレポートは必ず投稿まで到達させる。殺されて無言になる方が有害。
- **フックの `timeout` と実測所要時間を必ず突き合わせる**（settings.json の値を見る。実測31秒 vs 設定30秒のような設定は誤検知を量産する）。


**Why:** 「配った」「インストール済み」は「動く」ではない。特にキー読込とサンドボックスは**失敗が沈黙する**ので、集計や採用チェックが誤って✅を出し、規律を守っているつもりで従量課金のClaudeが全部やる状態が続く。

**How to apply:**
- env 読込は必ず共有パーサ経由（`tools/env-kv.mjs`: BOM除去・`export KEY=`・`KEY = "v"`・コメント・重複は最後・CRLF）。自前パースを各ファイルに書かない。壊れたファイルは `env-repair.mjs` で自動修復し、SessionStart の `hook-selfcheck` が検出時に直す。
- 「導入済みか」ではなく **「実際にその用途に使えるか」** で判定する（codex は version ではなく *書ける経路があるか*）。使えないなら🚨＋具体的な remedy を出す。
- Windows で外部CLIを叩く時は shell 経由の引用符に依存しない（`execFileSync` の配列渡し）。
- 秘匿値は状態だけ診断し、値をログ・stdout に出さない。

## 一覧を「LLM に一発で圧縮させる」と黙って大半が消える (2026-08-26 実測)
`MEMORY.md`(索引 161リンク) を openrouter/gpt-oss-120b に「135行以下へ圧縮・リンクは1つも削るな」と指示したら、
返ってきたのは **11行・57リンク＝104本が消えた**もの。エラーも警告も出ず、見た目は整った Markdown。
**そのまま上書きしていれば索引の2/3を失っていた。**
- 一覧・索引・移行表など「**要素を1つも落としてはいけない変換**」は、LLM の一発出力を信用しない。
  適用前に**集合として機械照合する**（例: 変換前後で `grep -o '[a-z0-9_]*\.md' | sort -u` を `comm -23` で差分ゼロ確認）。
  照合できない変換は委譲しない（スクリプトで機械的に merge する方が速く確実）。
- **共有ファイルの全文上書き自体が事故経路**。`MEMORY.md` や `next-session.md` は並行セッションが同時に追記している。
  部分編集（Edit）で足す。全文置換するなら直前に読み直して他セッションの追記を取り込む。

関連: [[feedback_distributed_hooks_never_registered_on_windows]] [[project_ai_executor_tools]] [[project_cost_work_loop]] [[feedback_test_under_real_runtime_conditions]] [[feedback_concurrent_sessions_share_worktree]]

## 索引の要約
- 「使えるか」で判定

**MCP の「connected」も同じ穴（2026-08-30 実測）**: サーバ一覧が緑でも、外部 CLI を子プロセスで起動するタイプの MCP は **`tools/call` の瞬間に初めて死ぬ**（Windows は `spawn("cli")` が `.cmd` を起動できず `ENOENT`）。`claude mcp list` の緑を疎通の証拠に使わない。切り分けは stdio へ生の JSON-RPC を流して `initialize → tools/list → tools/call` の3発。**出力を `| head`/`| tail` に流すとバッファされ「実行中」と「死んだ」の区別がつかない**のでファイルへリダイレクトする。直す時は**登録を書く側（installer / 自動修復スクリプト）を全部直す**。1つ残ると翌日戻る。
