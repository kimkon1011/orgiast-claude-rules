---
name: feedback-send-gate-windows-path
description: line-group-send の --text-file を /c/… 形式で渡すと送信承認ゲートが例外→汎用ブロック文を出す。C:/… 形式で渡す
metadata:
  node_type: memory
  type: feedback
  originSessionId: f7033944-c971-4360-85c2-a121235bf4c0
  modified: 2026-11-10T03:55:29.768Z
---

2026-11-10 270224BIGT。Git Bash で `--text-file /c/Users/...` を渡すと mail-send-approval-gate.mjs の fs.readFileSync が失敗し catch で汎用 BLOCK_REASON（「本文の全文をチャットに表示し…送ってよい」）を返す。承認不足と誤認して kim に「送ってよい」を3回言わせた。

**Why:** 汎用ブロック文は承認不足でなく内部例外のことがある。user の往復が最上位コスト。
**How to apply:** 送信系ツールの本文ファイルは必ず `C:/Users/...` 形式で渡す。汎用ブロック文が出たら user に聞き直す前に gate の catch 経路（パス・ファイル読込）を疑う。続く send-context-check は LLM 判定で、解決済みの件を未回答と誤判定することがある（履歴で解決を確認してから1回だけ再実行）。

追記 2026-11-12: gmail-draft.mjs --send の文脈承認は target＝下書きの threadId・本文＝下書きMIMEの実本文で照合する。send-context-check はメールアドレスでなく `--thread <threadId>` と、下書きから取り出した本文ファイルで実行する（アドレスで通しても送信時に汎用「処理に失敗しました」になる）。また承認提示の本文は下書きと空行まで一字一句同じにする。

- 2026-11-12 追記: 送信ゲート（mail-send-approval-gate）はコマンドの文字列を展開せずに読む。`--text-file "$S/x.txt"` のように変数を使うとファイルを読めず、「送ってよい」の後でも汎用の拒否文が出る。パスは C:/... を直接書く。
- 2026-11-12 追記: LINE bot（オージャスト金(読取専用)）の push が 429 "You have reached your monthly limit." を返した。月の送信上限に達すると bot からは送れない。その場合は担当者（佐藤さん）に貼って送ってもらう。

追記 2026-11-13: --body-file に $S のようなシェル変数を使っても同じ汎用ブロック文で止まる（ゲートはコマンド文字列を展開せずに読むため、ファイルを開けず catch→block）。パスは C:/ から始まるフルパスを直書きし、送信コマンドは単独で実行する。beeper-send は承認ゲートの後に send-context-check --channel beeper --target <chatID> のマーカーも要求し、receipt は60秒で切れるので、照合→receipt→送信の順に間を空けず実行する。

## 索引の要約
- --text-file は C:/ 形式。汎用ブロック文は承認不足とは限らない（2026-11-10 3往復の実害）
