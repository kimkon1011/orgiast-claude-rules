---
name: feedback-required-hook-can-silently-unregister
description: 必須hookはsettings.jsonから黙って消えることがある。出力が「変わらない」時はスクリプトより先にhook登録を疑う
metadata:
  node_type: memory
  type: feedback
  originSessionId: d1c42227-4230-4e94-9c3b-f35b0d4856bf
  modified: 2026-10-02T09:33:18.875Z
---

必須 hook は settings.json から**黙って登録が外れる**ことがある。2026-09-22、cost-reporter の表示が 9/16 の数値で止まった件の真因がこれだった（スクリプトは正常で、手動実行は常に成功していた）。`claude-cost-reporter.mjs` を手動実行した時に出た `🔧 必須hookが未登録だったため自動登録しました` が唯一の手がかりで、それまで一切の痕跡がなかった。

**Why:** 「毎回同じ数字が出る」「出力が更新されない」時、人はまずスクリプトのバグを疑う。しかし hook が呼ばれていなければスクリプトは一度も走らず、ログもエラーも何も残らない。エラーログが**空**なのは「失敗していない」ではなく「起動すらしていない」のサインでありうる。2026-10-02 にも同じ状態が再発しており、一度直しても再び外れる。

**How to apply:**
- 定期出力が更新されない時の調査順は ①hook が settings.json に登録されているか → ②手動実行が通るか → ③スクリプトのロジック。逆順でやると時間を溶かす。
- エラーログが空＝正常、と読まない。起動痕跡（lock の mtime、state の lastRun）と突き合わせる。
- 出力をキャッシュする仕組みには必ず「これは○月○日時点のキャッシュ」警告を付ける。古い値を今の値の顔で出すのが最大の実害（PR #511 で実装）。
- 自動登録は「次回セッションから有効」なので、直した直後のセッションでは効いていない。

関連: [[feedback-verify-with-direct-query-not-absence-of-logs]] / [[feedback-handoff-regret-root-cause-every-time]]
