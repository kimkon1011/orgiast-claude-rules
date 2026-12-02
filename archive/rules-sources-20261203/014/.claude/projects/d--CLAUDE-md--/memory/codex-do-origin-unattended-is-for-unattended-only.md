---
name: codex-do-origin-unattended-is-for-unattended-only
description: codex-do の --origin unattended は無人実行専用。対話セッションで付けると無人枠(日8件)を消費し、枠切れ時は弱い代替モデルに回って実装が不完全になる
metadata:
  node_type: memory
  type: feedback
  originSessionId: c8d99e2b-e350-43c3-926b-952b7b543f36
  modified: 2026-11-15T08:07:49.162Z
---

対話セッション（kim が画面を見ている席）から codex-do を呼ぶ時は `--origin unattended` を付けない。付けるのは夜間・自動再開などの無人実行だけ。

**Why:** 2026-11-15 三共精機の汎用ルール更新で、playbook の定型（`--origin unattended --timeout 1800`）をそのまま写して対話セッションから Codex を呼んだ。無人枠が 8/8（11/16 0:00 回復）で、Codex が起動されず DeepSeek（cheap-code）に回り、ツール4本・テスト・マニフェストを書きかけで止まった（ONBOARDING の本文が未編集のまま）。弱いモデルに複数ファイル実装＋PR着地を任せた形になった。
**How to apply:**
1. 対話セッションの呼び出し: `CODEX_DO_CHEAP_FIRST=0 node tools/codex-do.mjs --prompt-file <指示> --cwd <対象> --timeout 1800`（`--origin` なし）。`CODEX_DO_CHEAP_FIRST=0` は小さなモデルが先に走ってコマンドを実行せず「あなたの担当」と返す問題の回避（11/12 実測）。
2. 起動直後に出力の先頭行で `executor=codex` を確認する。`executor=fallback` や「無人枠 … のため codex を起動せず」と出たら、その場で止めて呼び方を直す（止める時は `pdf-visual-gate` のような指示ファイル名で CommandLine を絞って Stop-Process）。
3. 途中まで書かれた差分が worktree に残る。捨てずに「信用せずにレビューして仕上げる」指示で Codex に引き継がせる（指示ファイルに既存差分の状態を書く）。
4. playbook `codex-delegate` の定型を写す前に、無人か対話かで `--origin` を判断する。関連: [[booth-proposal-output-pdf-not-html-artifact]]
