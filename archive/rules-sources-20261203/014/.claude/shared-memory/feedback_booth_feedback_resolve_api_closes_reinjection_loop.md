---
count: 2
name: feedback-booth-feedback-resolve-api-closes-reinjection-loop
description: ブース制作アプリのFB対応は、コード修正だけでは終わらない。booth-feedback-intake.mjs --resolveでマスタシートの状態をdone化しないと毎晩next-session.mdへ再注入され続ける
metadata: 
  node_type: memory
  type: feedback
  originSessionId: daf187a9-0204-40f1-9ff3-b6cf4aaa5d53
  modified: 2026-09-02T19:25:41.109Z
---

# コードを直しても `--resolve` を呼ばないと同じFBが無限に再注入される

2026-09-03、`fb-1788330812393-w0zfy9d1`(E16セルの「完了」偽装バグ)を担当した auto-session が、
`next-session.md` の91行目で**既に✅済みマークされているのに**700行目のブロックで**また未済みとして
出現している**のを発見した。原因は [[project_booth_app_feedback_and_learning_loop]] の1-d/1-e節にある
「本文の `[FB:<key>]` の存在を正・台帳は履歴」という再注入ガード自体は正しく動いていたが、**マスタ
「不具合要望」シートの状態列(`resolveFeedback` API)を誰も呼んでいなかった**ため、intake側からは
「まだ未解決」に見え続けていたこと。

`~/.claude/booth-feedback-ledger.json` を見ると `lastStatus:"new"` のまま
（コード側は 66412e0/dce99e5/295d00b で実際に直っていたのに、である）。

## How to apply

- ブース制作アプリのFB(不具合要望)対応が終わったら、コード修正・clasp push・実機検証に加えて
  **必ず** `node orgiast-claude-rules/tools/booth-feedback-intake.mjs --resolve <key> --status done --note "<何をどう直したか>"`
  を呼ぶ。これが無いと次回のintakeで**確実に**next-session.mdへ再注入される（1回だけでなく毎晩）。
- 対応前に必ず `~/.claude/booth-feedback-ledger.json` の該当keyの `lastStatus` を見る。`new` のままなら
  過去に「コードは直したが resolve を忘れた」可能性が高い＝実装より先に実機検証で現状を疑うこと。
- 同一ダイアログから数分差で複数FBが来ることがある（今回は2.5分差で2件、実質同一事象の言い換え）。
  片方だけ直して片方を放置すると片方だけ再注入され続ける。両方セットで resolve する。
- `next-session.md` に同じkeyが複数ブロック（古いSLA未実装時代の残骸ブロックと現行ブロック）に
  重複して残っていることがある。取り消し線は**見つけた全ブロック**に入れる（片方だけだと紛らわしい）。

関連: [[project_booth_exec_panel_percase]] [[project_booth_app_feedback_and_learning_loop]]
[[feedback_booth_drive_cmdqueue_enables_live_verify]]
