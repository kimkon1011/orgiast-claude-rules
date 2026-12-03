---
name: feedback-send-context-check-target-thread-id
description: gmail-draft.mjs --send 前の send-context-check は --target に「スレッドID」を渡す。アドレスで取ると承認が見つからず汎用エラー「処理に失敗しました」で止まる（2026-11-13）
metadata:
  node_type: memory
  type: feedback
  originSessionId: a9d75ad9-2a1e-4630-99b6-1f5d0aa644f3
  modified: 2026-11-13T01:26:48.026Z
---

gmail-draft.mjs --send は、送信前の承認マーカーを下書きの threadId で照合する（assertContextApproved target=threadId）。send-context-check を `--target ogawa@bc9.jp` のようにアドレスで実行すると、マーカーが一致せず、safeFailure が理由を握りつぶして「処理に失敗しました（認証・通信・API 応答を確認してください）」とだけ返す。

**Why:** 2026-11-13 鹿沼 小川様宛て（スレッド 1a16225d64625eb4）で、送信に3回失敗した。最終的に kim が下書きを手動で送った。また、アドレスで実行したチェックは、別件名のスレッド（11/6「確認事項の件」でイオン回答済み）を見落とし、回答済みの質問を再送しかけた。

**How to apply:** 返信は `--thread-id <id>` で下書きを作り、send-context-check は `--target <同じthreadId>` で実行する。あわせて宛先アドレスで Gmail 全体を検索し、別件名の回答を自分で確認する。汎用エラーが出たら、まず承認マーカーのターゲットを疑い、Gmail の送信済みを読み戻して二重送信がないことを確認する。関連: [[feedback-read-thread-before-send]]

追記 2026-11-16 (C0039): --target にスレッドIDだけで実行すると gmail-draft --send の PreToolUse が「整合性チェックが必要」で止まった。宛先アドレス（kohno@...）でも再実行したら通った。スレッドIDで中身を確認→アドレスでも実行、の両方を行う。

追記（2026-11-17 会場4件）: 承認マーカーは本文のハッシュがファイル名なので、同じ本文を複数宛先へ送るときは最後に照合したスレッドしか有効にならない。1件ずつ「照合→送信」を続けて実行し、並列にしない。--send を複数含む1コマンドは送信フックが止める。送信後は mailer-daemon を newer_than:1d で読み、不達を電話に切り替える。

追記 2026-11-18（MACオフィス）: 社外宛てで send-context-check に --kim-approved を付けると、社内メンバー専用の経路に入り「既存の社内メンバーリストにない宛先には使えません」で exit 1 になる。ok:true と表示されても承認マーカーは書かれず、--send が「整合性チェックが必要」で止まる。社外宛ては --kim-approved を付けず、--target <threadId> で実行する。LLM の誤指摘（見積は添付PDF名で確認できる、署名がフルネーム、など）は --intended-change で根拠を添え、1回だけ再実行する。最後に「承認マーカー: …json」の行が出たことを確認してから送る。

追記 2026-11-18（TAO）: 申込書PDFにだけ書かれた請求日・支払期日をメール本文に書くと、--send の整合性チェックが「スレッドに無い」と block する（添付PDFの中身は読まない）。本文は変えず、--ack-consistency "<申込書の記載どおり>" を付けて送る。送信フックは --kim-approved 付きの照合では通らないので、--target <threadId> で照合し直してから送る。

## 索引の要約
- アドレスで取ると gmail-draft --send が汎用エラーで止まる・別件名の回答も見落とす（2026-11-13）
