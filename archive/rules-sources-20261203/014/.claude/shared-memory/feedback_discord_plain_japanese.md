---
name: feedback_discord_plain_japanese
description: kim への Discord 通知は「システムを知らない高校生でもわかる」短く簡単な日本語。内部コード・コマンド・ID・英語略語を本文に出さない
metadata:
  node_type: memory
  type: feedback
  originSessionId: a596cefc-5cea-4568-8fea-c11e2e2fbb54
  modified: 2026-10-13T00:10:55.693Z
---

Discord に送る通知文（autopilot・夕方ダイジェスト・停滞催促・判断待ち など全部）は、**システムを知らない高校生が読んでも意味がわかる**日本語で書く。

- 出さない: `daily_iter_cap` `runner_error` `noop` `P1` `PR#` `gh ...` コマンド、`FB-fb-...` 等の内部ID、「担当PC」「フリート生存判定」「長期停滞」のような内部用語
- 書き方: 1文を短く、最大3〜4行。「何が起きたか」「kim が何をすればいいか（返信する言葉）」だけ
- 例: `✅ 終わりました: ○○` / `🟡 だいたい終わりました。まだ確かめられていないこと: ○○` / `▶ 次はこれをやります: ○○。やめてほしいときは「止めて」と返信してください。`

**Why:** kim 2026-10-10「Discordに送る文言をシステムがわからない高校生でもわかるようにシンプルかつ簡単に書くようにして」。「完了条件を検証しました」等の定型文が意味不明で、中身の確認もできなかった。
**2026-10-13 再発**: テンプレートは平易でも、差し込む変数（目的名・確かめたこと）が台帳の生文字列のまま届いた（「feedback-zero-sweep の FEEDBACK_KIM_DISCO」「gh pr view 747 の read-back: state=MERGED…」）。kim「この件だけ翻訳して終わってないか、根本解決したか」。**文言ルールだけでは変数経由で必ず漏れる** → 送信の共通出口 notify-kim で内部用語を検出し安いLLMで平易化する仕組みにした（feat/plain-ja-notify）。
**How to apply:** 通知文言を新規作成・変更するときは毎回このルールで書き、テストで内部コードが含まれないことを確認する。分かりにくいと言われたら、その1通の翻訳で終えず「どこで作られた文か」を辿って出口で直す。関連 [[feedback_autopilot_done_needs_real_outcome]]
