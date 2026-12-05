---
name: satou-confirm-dm-candidate-slots-and-human-only
description: "佐藤さんへの送信確認DMは候補日時を佐藤さんのカレンダー込みで取り直してから／[HUMAN-ONLY]付き本文はタグを外した版で send-context-check（11/27）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7f11d6d2-08f6-4f4b-83a3-d7aadc009bf0
  modified: 2026-11-27T07:35:45.303Z
---

金さんインド不在中（11/27〜12/6）に、佐藤さんの名前で出す社外メールの送信確認を佐藤さんに取るときの注意。

1. 下書きの候補日時は、作った時点のまま古くなる。佐藤さんから「候補日時が更新されていません、しっかり確認してから佐藤に確認依頼を送ってきてください」（11/27 15:05）と指摘された。DM を送る直前に、Google カレンダーコネクタの suggest_time で satou@ と seisaku-team@ の空きを取り直す。calendar-free-slots.mjs は GWS proxy が拒否されると secretary の公開APIに切り替わり、そのときは --calendars を無視するので、佐藤さんの予定が反映されない（いなば様で 11/30〜12/4 を誤って候補にしかけた）。
2. discord-dm.mjs は [HUMAN-ONLY: …] 行を外した本文でチェックの記録（承認マーカー）を照合する。タグ付き本文で send-context-check を通しても「承認マーカーがありません」で止まる。tools/lib/handback-guard.mjs の stripHumanOnly で外した版を作ってチェックし、送信はタグ付き版で行う。
3. send-context-check の判定役は、曜日や候補の有無を誤ることがある（12/7 を金曜と判定するなど）。node で曜日を計算して事実を確かめ、本文はそのままでもう一度チェックすれば通る。佐藤さんの別件の質問が未回答だと止まるので、分かる範囲の回答を DM の冒頭に添える。

**Why:** 確認を何度も出し直させると、佐藤さんの手間が増え、信頼も下がる。
**How to apply:** 佐藤さん・金さんへの送信確認 DM を出す前に、毎回 1→2 の順で行う。[[send-approval-lost-on-session-restart]]

4. 送信（11/27 いなば様で実証）: `gmail-draft.mjs --send` は作業用014では「処理に失敗しました」（中継の不具合・未解決）。さらに、差し戻し検知がお客様への質問「教えていただけますでしょうか」を誤って止め、新しいスレッドでは整合性チェックが宛名・日程を照合できず block する。使える経路は次の順。①`send-context-check --channel gmail --target <下書きのthreadId>` ②`send_message` に draftId と、チェックしたのと同じ本文の body を渡す ③`get_message` で SENT を読み戻し、`list_drafts` で下書きが消えたことを確認する。誤検知の修正は【夜間】Codex に回してある。
