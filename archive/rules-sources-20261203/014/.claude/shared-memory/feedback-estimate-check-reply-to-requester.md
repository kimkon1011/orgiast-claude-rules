---
status: PROMOTE
count: 4
name: feedback-estimate-check-reply-to-requester
description: 見積チェック（経理の「原価確認」依頼）は台帳の手順でチェックし、依頼主の Discord メッセージへ返信し、見つかった間違いを台帳に追記する（cr 2026-10-18）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 99ccd270-534e-4fe1-8737-853cf82da682
  modified: 2026-10-17T23:55:00.617Z
---

cr さんの指示（2026-10-18）: 見積チェックを今後 Claude が担当する。手順は制作アプリの見積ノウハウ（KNOWHOW-REBOOTH.md §12.4）を元にし、誤字脱字に加えて「こんな間違い・訂正があった」を蓄積していく。チェックが終わったら Discord で連絡する。**連絡先は辻さん固定ではなく、依頼主への返信の形にする。**

- 手順と指摘台帳の正本: booth-production-app `docs/ESTIMATE-CHECK-LEDGER.md`（2026-10-18 に PR #36 で提出・OPEN。master に入ったか確認してから参照。未マージならブランチ `docs/estimate-check-ledger` を読む）
- 依頼が来る場所: Discord「請求・原価確認【イベント】」channel 1384324158095228949。依頼主は主に辻有香（user 1382623500124033079）。メンション先 1382566741464449124 は辻さんではなく**百瀬さん（休職中）**
- 返信: `mcp__claude_ai_Discord__reply_message` で依頼メッセージへ返信（clawd-connector ボットとして投稿できることを実測）
- 請求書の中身: Discord 添付画像は WebFetch で取得すると tool-results に PNG が保存され、Read で読める。原本は seisaku-team@ Gmail（keiri2@ 宛）
- 見積の値: booth-cmd.mjs `_debug_readCellsBySs` → Drive コネクタ read_file_content。Drive コネクタで見積ファイルを直接読むと構造だけで値が返らない
- 過去に申告された間違い: 小計の合計が合わない、消費税の二重計上。2026-10-18 の実例: 割引行の原価側計上（=E/2）、数量空欄で原価0円、見込み原価に請求を足すと二重計上

- **見積を直すときは別シートに作る。人から直接頼まれない限り「管理画面（正式）」は変更しない**（cr 2026-10-18 追加指示）。`booth-cmd.mjs EstimateFix_copySheet '["<ssId>"]'` で `Claude_見積修正案_MMdd_HHmm` を作り、そこへ `_debug_writeAndRead`。本番 GAS の `_debug_writeAndRead` は（正式）を含むシート名を拒否する（直接頼まれた時だけ5番目の引数 `USER_REQUESTED_OFFICIAL_EDIT`）。2026-10-18 本番反映済み・master 未マージ（PR #36）
- codex-do は指示文に「修正/追加して/作って/実装」があると編集を期待し（wantedEdit）、作業ツリーが変わらない操作だけの依頼を empty_diff 失敗と誤判定して astra で再実行→gemini-cli へ回送する（2026-10-18、EstimateFix_copySheet が2回走り修正案シートが2枚できた）。**操作だけの委譲は `--no-escalate --no-fallback` を付け、指示文から上の語を外す**（同日実測: exit 0・1回だけ実行）

**Why:** 百瀬さん休職で原価確認の依頼が 10/15 から未回答のまま止まっていた。辻さん以外からも依頼が来る。
**How to apply:** 原価確認・見積チェックを頼まれたら、台帳の手順で金額整合→原価整合→請求書→表記の順に見て、依頼主へ返信し、新しい間違いを台帳の先頭に追記する。関連 [[project-booth-estimate-template-defects]] [[project-cr-pc-sheets-write-relay]]

## 索引の要約
- 請求・原価確認ch・手順は booth docs/ESTIMATE-CHECK-LEDGER.md・1382566741464449124 は百瀬さん・修正は別シート（正式は直接依頼時のみ）
