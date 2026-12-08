---
name: feedback-cheap-lane-writes-sjis-body
description: codex-do の deepseek フォールバックに送信本文ファイルを作らせると Shift-JIS で保存し、pre-send-reply-check を素通りして文字化けが送られる
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0344e27c-f539-482e-a3aa-cb9f1071039c
  modified: 2026-11-30T08:15:55.610Z
---

2026-11-30 17:11、無人毎時で deepseek フォールバックに本文ファイル作成から送信まで任せたら、本文が Shift-JIS で保存され、pre-send-reply-check は合格、sendMessage がそのまま送り、澤田さん LINE に文字化け（53012）が届いた。

**Why:** PowerShell の既定出力が Shift-JIS。送信前チェックに文字コード検査が無い（2026-11-30 時点）。
**How to apply:** 送信本文は監督が Write ツールで UTF-8 の .md として作り、委譲先には「本文ファイルを作り直さない・fs.readFileSync(path,'utf8') で読む・送信前に U+FFFD 検査」を指示書に書く。送信後は read.mjs 等の生出力で本文を読み戻してから完了扱いにする。ゲート化の指示書は gb-offload-tmp/hourly-1130-17/mojibake-gate.md（Codex 無人枠回復後）。[[feedback-cheap-lane-research-fabricates-require-evidence]]
