---
name: project-trial-contract-gas
description: 入社トライアル雇用契約書の自動発行 GAS（フォーム→本人用 Doc 生成→共有）。Script ID・フォーム URL・コマンドキューフォルダ・運用の決定事項
metadata:
  node_type: memory
  type: project
  originSessionId: dcc694dd-80a6-4cee-8c8c-247fe07a4676
  modified: 2026-10-08T13:53:03.815Z
---

**背景:** 候補者全員に原本 docx（閲覧のみ）を送っていたため「書き込めない」問い合わせと編集権限リクエストが多発。2026-10-02 にフォーム方式へ切替済み。

- GAS「トライアル雇用契約書 自動発行」: Script ID `1pscu8Kto3_6DKYZ3jTXTiWgzsDrENehekgUj0LQKi9gbs4i7Fv9Mo1fH`、ローカル `C:\Users\uers\Downloads\trial-contract-gas`（clasp 管理・git 未初期化）
- 入力フォーム: `https://docs.google.com/forms/d/e/1FAIpQLSds8DUWjxUv2iAVou9MoKXLljLQ5DLTZsExKPkyZEJlXb3LZw/viewform`（ログイン不要）
- テンプレ Doc `1Q0X_Dww6O8UwEqIbQqGsEtMy3hCAPR9M0Pb9Lqwy8EU`、発行済フォルダ `1qxaxrn2QDc4VTgzIed0qmaW-hberYUJD`、コマンドキュー `claude-trial-contract-cmds` = `1JgAfkiSN_ZAhC7-ybYjZabsRmSNpHNA8`（_COMMANDS_: status / reissue(行番号) / setupForm）
- 原本 docx `1rpHxOZ89N9oEQTYhGFIP9Jv_ZihzM7cJ` は過去候補者3名の writer を削除済み。記入用 Doc の /copy URL も Script Property COPY_URL にある
- **決定（Gmail 実測 2026-09-28）:** 時給は 1,207 円（契約書の 1,204 は旧値）、代表者名は「野村 功勇」が正。HOURLY_WAGE は Script Property で上書き可
- 廣瀬さん（Discord: cinnamon_snow / 1382627492980068414）が案内メールテンプレの担当。差し替え依頼は 2026-10-02 DM 済み
- 2026-10-08 改修: フォームは6項目（氏名/メール/住所/開始日/終了日/勤務形態）。勤務時間・休憩・週所定は Common.gs `WORK_TERMS_` で勤務形態から自動記入（フルタイム=9-18時・休憩60・週40／副業=本人決定9-22時・法定休憩・期間合計80h）。既に権限がある人（社内）でも止まらない。E2E は scratchpad の submit.cjs 方式（viewform から fbzx を取って formResponse に POST）で実トリガーまで確認できる。回答シート `16dHqSOjHTYFxceeyv_TO4Co7NCkcbKQ-w_CMjrw1zi0`
- 候補者が今も原本 docx に編集リクエストを送ってくる（10/08 2件）＝廣瀬さんの案内テンプレが古いリンクのままの可能性
- 未解決: 案内メールの「金 功勇」表記と契約書の「野村 功勇」の不一致は契約書側を正として放置（候補者向けテンプレは廣瀬さん管理）
- 2026-10-09 resume 追加検証: 発行済4件すべての Doc 本文を実物 export で確認（未置換 `{{}}` なし・氏名一致、副業行 `12lmf9P…` 含む）→ 問題0。**onFormSubmit トリガーは稼働中**（行4=辻有香 10/07・行5=テスト副業 10/08 22:51 が result_*.txt を伴わず自動発行済化＝キュー経由ではない）。夜間確認は `scratch/trial-contract/verify-intake.mjs`（読み取り専用）1コマンドで可: 状態列判定＋「行在るが状態空（トリガー未実行の症状）」検出＋Doc本文検証、失敗で exit 2。
- 2026-10-09 検証（auto-session）: 回答シートは「フォームの回答 1」1枚のみ（sheetId 832186865）。全4行=発行済。10/02のテスト行(行2, kim@orgiast.jp)の `ERROR: 候補者にcommenter以外の既存権限があります` は改修前コード由来で、キュー `{"command":"reissue","args":[2]}` 一発で発行済化（既存十分権限なら通知せず通る）。候補者2名(ショコラティエ kurere0905 / 神詩織 kazuya.taiske.love)はまだ未回答で行なし。フォームは受付中・6項目。運用: DWD(SA+kim@orgiast.jp, drive scope) で回答シートは `files/{id}/export?mimeType=text/csv`、コマンドキューは CMD_FOLDER_ID=1JgAfkiSN_ZAhC7-ybYjZabsRmSNpHNA8 に cmd_<id>.json を multipart アップロード→1分トリガー→result_<id>.txt を read-back（scratch: auto-session-tree/.claude/scratch/trial-contract/）
