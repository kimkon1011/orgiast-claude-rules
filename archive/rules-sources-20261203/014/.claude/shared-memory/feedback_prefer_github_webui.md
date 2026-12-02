---
name: feedback-prefer-github-webui
description: ユーザー手数を最小化するのが第一優先。Web UI は CLI/スクリプトが失敗実績ありの場面に限定して使う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
---

**最優先ルール: ユーザー側の操作手数を最小化する。** Claude (私) が代行できるなら代行する。

**判断フロー:**

1. **私の CLI で単発・確実に動くなら → 私が CLI で実行**
   - 例: `gh secret list`, `gh workflow run`, `gh run view`, `gh variable set`(値を私が持っている場合), `git commit/push`, `gh repo create`, ファイル編集, ライブラリインストール
   - メリット: ユーザー手数ゼロ。即実行・即結果確認できる

2. **CLI/スクリプトが失敗実績ある領域 → Web UI に切り替え**
   - 失敗実績: (a) PowerShell 5.x で日本語含むスクリプトファイルがパースエラー、(b) `Read-Host` への長文 secret ペーストが不安定、(c) 日本語パス（`配布`等）でのスクリプト動作不安定
   - 該当ケース: 機密 secret の登録（ユーザーしか値を知らない）、複数項目の対話入力、PowerShell スクリプト経由のクリップボード操作
   - Web UI に切り替えると: ブラウザの確実な入力 UI + 視覚確認できる

3. **値が秘匿情報でユーザーしか持っていない → ユーザー作業（Web UI 推奨）**
   - 例: `FREEE_CLIENT_SECRET`, `ANTHROPIC_API_KEY` 等の登録
   - 私には値を渡さず、ユーザーが Web UI で直接入力

**Why:** ユーザーは経営者で、技術手順をなぞる時間より意思決定の時間に集中したい。同時に Windows + PowerShell 5.x 環境で日本語スクリプト系の事故が複数回発生済み（2026-05-13）。両方の制約を満たすには「私が代行できる範囲は代行、できない／壊れる範囲だけ Web UI を案内」が最適解。

**How to apply:**
- 作業を切り出す前に「これは私が CLI で代行可能か？」を最初に判断
- 代行可能なら、ユーザー報告を待たず私が実行 → 結果報告
- 代行できない場合のみ、その場で Web UI 手順をピンポイントで提示（クリック箇所と入力値を具体的に）
- 「全部 Web UI でやれ」と言われていない。**事故が起きる領域だけ Web UI**、**動く領域は CLI 代行**

関連: [[project-orgiast-100oku]]
