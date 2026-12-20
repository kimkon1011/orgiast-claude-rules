---
status: PROMOTE
count: 3
name: feedback-e2e-no-mutate-prod-shared-state
description: 本番共有状態(設定/署名/実レコード)を保存・変更するe2eは書くな。汚染が実メールに乗る
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 177e5955-7a36-4d71-b9ae-d8a1088ca497
---

anniversary-mail の settings-signature e2e が「署名欄を編集→保存→復元」する設計で、復元が不安定だったため本番 app_settings.signature に「（e2e確認 176）」「（e2e確認 188）」の2行が残留。**署名は実際の営業メールのフッターに載る**ため、放置すれば顧客に汚染文字列が送られる事故だった（後で別作業中に発見）。

**Why:** e2e を本番URL（共有DB）に対して走らせているのに、テストが shared な設定行を UPDATE していた。復元ステップは timing/多重実行で信頼できず、汚染が蓄積する。読み取り検証と違い、書き込み検証は「後始末が完璧に効く」前提が崩れると本番を壊す。

**How to apply:**
- 本番/共有DBに対する e2e は**読み取り専用にする**。編集可否は `expect(field).toBeEnabled()` と保存ボタンの表示、および `fill()` で値が入る（保存しない＝ページ離脱で破棄）ことまでで検証する。`save→restore` パターンは使わない。
- どうしても保存の end-to-end を確認したいなら、使い捨てDB/専用テナント、または「その場で作って消せる throwaway レコード」に対してのみ行う。共有 settings 行・実企業レコードは対象にしない。
- 権限系の検証は「サーバー側ガードのコード変更（例: role チェック撤廃）＋ UI の disabled 属性の enabled 検証」で十分。実保存までやらない。
- 過去に汚染を作ったら、実メール本文/フッターに使われる値（署名等）を最優先で read-back クリーンアップする。関連 [[feedback-execute-verify-before-done]] [[feedback-input-type-email-blocks-multi]]

## 索引の要約
- 本番共有状態を保存変更するe2eは書かない(署名汚染が実メールに乗る)。読取り+enabled検証に留める