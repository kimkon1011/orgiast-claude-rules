---
name: feedback-todo-list-crosscheck-all-channels
description: 「今日やること・要対応」一覧は、各項目を送信済み(seisaku-team@＋担当者本人)・LINE・Discord・アプリ受送信で済みか照会してから出す。下書き残存/議事録の宿題/次回連絡日超過は未対応の証拠ではない
metadata:
  node_type: memory
  type: feedback
  originSessionId: aa33f55d-b499-4643-b3e6-54056082c582
  modified: 2026-10-28T11:59:44.649Z
---

「今日やること・要対応・未返信」を洗い出すときは、各項目を出す前に「もう済んでいないか」を全チャネルで照会し、済みは除外する。残す項目には照会した経路を書く。user に残すのは人にしか決められない判断だけ。

**Why:** 2026-10-28、下書き・tldv・営業自動化アプリだけを見て「今日が期限」と一覧化したら、システナの見積は前夜 21:43 に kim が送信済み、エイトの LP は LINE「エイト様✕オージャスト」で 19:03 に送付済み、堀尾様の確定メールも送信済みだった。kim「ちゃんとそういうところ見てから送って」「ユーザーに手間を掛けさせすぎ」。全PC全アカウントのルールにせよと厳命。

**How to apply:**
- Gmail 送信済みは seisaku-team@ と案件担当者本人のアカウントの両方を `tools/gmail-search.mjs --user <addr> --query "in:sent ..."` で見る（satou@ は 2026-10-28 時点で DWD が unauthorized_client＝未確認と書く）。
- LINE は営業自動化アプリの Supabase `channel_messages`（channel='line'、`subject` に「LINE: <グループ名>」）で読める。
- 下書きは本文と添付の有無まで読む（法の里宛て下書きは「添付します」とあるのに添付なしだった）。
- 正本ルールは orgiast-claude-rules ONBOARDING.md §1.1 の🔴行。関連: [[reference-seisaku-team-gmail-draft-route]] [[project-aujust-sales-automation]]
