---
name: feedback-fallback-executor-report-unreliable
description: codex-do.mjs の fallback 実行は「作業ツリーを1行も変更していません」と警告するが、実際は gemini-cli が変更済みのことがある。主張ではなく実ファイルで判定する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 26345e6b-b0a8-4244-874a-b814c5f5fa21
  modified: 2026-09-22T15:10:43.127Z
  count: 4
  status: PROMOTE
---

**委譲実行者の自己申告は、完了・未完了のどちら向きにも外れる。判定は必ず実ファイルで行う。**

2026-09-23、`codex-do.mjs --prompt-file <指示> --cwd [path]` を実行。このPCは WSL 未導入のため Codex は起動できず、`executor=fallback:gemini-cli` に落ちた（[[project-codex-delegation-broken-windows]] と同じ既知事象）。fallback は最後に

> 🚨 フォールバック(gemini-cli)は作業ツリーを1行も変更していません。指示が届いたか確認してください

と**警告を出したが、実際には `Code.gs` は指示どおり変更済み**だった。Read で実ファイルを確認して初めて分かった（構文チェックも `SYNTAX OK`）。

**Why:** この警告は「fallback は書き込み権限が無いかも」という保守的な定型文で、実測に基づかない。逆に Codex 成功時も「実装しました」と言って差分ゼロのことがある。**どちらの向きの申告も信用できない。**

**How to apply:**
- 委譲したら、報告を読む前に**対象ファイルを Read して差分を自分の目で確認**する（`git status`/`git diff` が使える場所ならそれで）。
- 構文系の完了条件は指示者が自分で実行して確かめる（`node -e "new Function(...)"` / `--selftest` / lint）。委譲先の「実行しました」を根拠にしない。
- fallback の警告文を見て**そのまま再実行しない**（二重適用のリスク）。まずファイルを見る。

関連: [[feedback-verify-claimed-completion]]、[[project-codex-delegation-broken-windows]]、[[feedback-delegate-forbid-guard-bypass]]
