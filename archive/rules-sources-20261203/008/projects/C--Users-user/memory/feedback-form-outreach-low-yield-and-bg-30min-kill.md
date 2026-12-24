---
name: feedback-form-outreach-low-yield-and-bg-30min-kill
description: 問い合わせフォームの自動送信は届くのが1割未満（第5便104社で確認8社）。一括の打診はメールアドレスのある先を優先。Bash の run_in_background は約30分で止められるので長い送信は Start-Process で別プロセスに
metadata:
  node_type: memory
  type: feedback
  originSessionId: b045ba93-27d3-4678-b362-f2543f4d04bc
  modified: 2026-11-25T01:12:27.457Z
---

2026-11-25 エイト第5便（260430EIG）で実測:
- 事前に「HTTP 200・フォームあり」と確かめた104社でも、Codex のフォーム自動送信で届いたと確認できたのは8社（完了画面6＋自動返信2）。認証25・窓口なし24・営業お断り9で6割超が送れない。第4便のメールは95通中94通が届いた。
- Codex が汎用スクリプトで一括判定すると「フォームが無い」を量産する。1社ずつ見直すパス（send-retry-noform.md 型）でも0〜1社しか増えなかった。
- Claude Code の Bash `run_in_background` で起動した codex-do は約30分で killed になり、送信途中の会社が submitting のまま残る（再送はしないので安全だが未完）。長い送信は PowerShell の Start-Process（-WindowStyle Hidden、引数配列の変数名は $args を避ける）で別プロセスにする。
- 起動直後に結果ファイルを0件で先に書くワーカーがある。結果ファイルの有無で完了を判断せず、プロセスの終了と台帳で判断する。

**Why:** 期日のある打診で、届く数を見誤ると目標に足りないまま締切を迎える。
**How to apply:** 打診の便は、メールアドレスのある先を主にし、フォームは補助にする。フォームで送った数は「届いたと確認」と「不明」を分けて報告する。長い一括処理は別プロセスで起動し、見張りは PID で行う。関連 [[feedback-dedupe-outreach-list-before-bulk-send]] [[reference-eig-outreach-send-ledgers]]

## 索引の要約
- 第5便104社で確認8社、bg 実行は約30分で killed（2026-11-25）
