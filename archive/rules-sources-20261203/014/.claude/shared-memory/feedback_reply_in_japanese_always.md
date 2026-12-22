---
name: feedback_reply_in_japanese_always
description: kim への応答は必ず日本語。2026-10-09 に完了報告を英語で出して「英語でよくわからない」と指摘された。Stop フック japanese-reply-gate で機械的に差し戻す
metadata:
  type: feedback
---

kim への応答・途中経過・完了報告は**すべて日本語**で書く。英語にしてよいのはコード・コマンド・関数名・固有名詞だけ。

**Why:** 2026-10-09 の印刷物チェックシート改修セッションで、途中経過と完了報告を英語で出し、kim に「英語でよくわからない。日本語で」と指摘された。原因は、システムプロンプトと hook の指示文が英語で、途中でモデル切替（Fable→Opus）もあり、英語の出力スタイル指示に引きずられたこと。日本語で書く明示ルールがどこにも無かった。

**How to apply:** 書き出しから日本語で書く。Stop フックの差し戻し後の書き直しも日本語。機械化として `C:/Users/uers/orgiast-main/tools/japanese-reply-gate.mjs`（stop-gate-runner に組込み済み）が、英単語15語以上かつ日本語文字が英単語数の1.5倍未満の応答を block する。誤検知で困ったら閾値を調整する。ルールは ~/.claude/CLAUDE.md 冒頭にも記載。関連: [[feedback_handoff_regret_root_cause_every_time]]
