---
name: project-meeting-copilot-jev-idea
description: Meet カンペ（tools/meet-cue.mjs）。Bot が Meet に入り字幕→Jev 判定→カンペ Doc（Google ドキュメント）に「言うこと」を差し込む。PR #1933 で main 取込済(2026-11-12)。実 Meet 画面のセレクタは未検証
metadata:
  node_type: memory
  type: project
  originSessionId: 59017f48-c13c-47c7-a08b-ecb9bd3a7a7a
  modified: 2026-11-12T11:58:46.961Z
---

- 発案 2026-10-26 kim（打合せ中に新人がベテランのように話せるカンペ）。2026-11-12 に実装し PR #1933 で main に取込（merge a00e818c）。
- 使い方: `node tools/meet-cue.mjs start --url <Meet URL> --staff <社員メール> [--title] [--brief|--cards-file] [--debug-dom]`／kim の手動指示 `say "<セリフ>" [--material URL]`／検証 `simulate --transcript-file <txt> --doc`／`doctor`／`login`。説明 Doc: 1DrVqmVE6kfGbY-Om0Ek06jxAx6IcxagqawO27-UV9uE。
- 届け先は Discord DM ではなくカンペ Doc（seisaku-team 所有・Drive「Meetカンペ」フォルダ・kim writer）。理由: discord-dm.mjs は1通ごとに send-context チェック必須でリアルタイム不可。Doc なら kim の直接書き込みもそのまま届く。
- DWD は `documents` スコープ未許可（unauthorized_client）。Docs API は `drive` スコープで動く（実測 200）。
- 定番カードの data は空（捏造数字禁止）。数字は brief／cards-file にあるものだけ。sanitizeCardData が除去。
- Bot 名義 = seisaku-team@orgiast.jp のプロファイル `~/.claude/browser-profiles/meet-bot-seisaku`（未ログイン。未ログイン時はゲスト「オージャスト カンペAI」で参加リクエスト→社員が承認）。
- 未検証: 実 Meet 画面の MEET_SELECTORS（参加ボタン・字幕 DOM）。初回の実打合せで `--debug-dom` を付けて検証・修理する。

- **kim 訂正 2026-11-12**: 「Claude に頼めば動く」は手作業扱いで不可。カレンダーの社外 Meet に人の操作ゼロで自動参加し、カンペ Doc の URL をカレンダーに入れるのが要件。元予定の説明欄は社外にも見えるため書き換えず、社内参加者だけの非公開予定「📝カンペ: …」に URL を入れる（tools/meet-cue-scheduler.mjs、タスク OrgiastMeetCueScheduler）。
- Bot ログイン: Chrome「Profile 13」= seisaku-team。稼働中 Chrome が Cookies をロックし非管理者では複製不可（esentutl /vss も不可）。Chrome が閉じた瞬間に自動複製を再試行する方式。

**How to apply:** 機能を作る時は「起動のきっかけ」まで自動化する（カレンダー・受信・定期ジョブ）。 kim が「○○の Meet にカンペ入れて」「打合せ中に指示を出したい」と言ったら meet-cue start を使い、初回は --debug-dom で DOM を保存してセレクタを直す。Jev の導入状態は [[reference-typesafe-jev]]、案件情報源は [[case-consult-sources]]。
