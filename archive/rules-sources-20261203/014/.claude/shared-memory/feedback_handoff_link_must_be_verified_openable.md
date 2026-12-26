---
name: feedback-handoff-link-must-be-verified-openable
description: 人に渡すリンクは「Claude 自身が開いて目的の画面が出る」「期限は人の反応時間（数日）」「文書内のリンクは read-back でhref一致」を満たすまで渡さない。read-back 失敗の Doc を渡して kim に二度手間（2026-11-11 厳命）
metadata:
  type: feedback
  originSessionId: e994533b-9111-480d-839d-692737f78406
  modified: 2026-11-12T08:01:12.946Z
---

2026-11-11 kim 厳命（全PC・全アカウント・全プロジェクト）: パスキー登録リンクを2回とも開けず「二度手間」。原因は3つ。
1. **期限が人の反応時間より短い**: 登録リンクが24時間で、kim が開いたのは38時間後。人が1回だけ操作するものは最低7日、または自動再発行にする。
2. **検証失敗を握りつぶした**: `gdoc-publish.mjs` が Docs API 403 → HTML フォールバック → `read-back: 本文が一致しません`（exit 1）だったのに、MCP で中身を読めたからと渡した。フォールバックは `<pre>` 1本で改行境界が崩れ、URL の直後に次行の「2.」が連結した。
3. **期限を手計算で誤報**: token の exp を読まず 19:36 と書いた（実際は翌 08:56）。

**Why:** user の手作業1回は最上位コスト。リンクが開けないと「開く→失敗→報告→再発行→開く」で3往復になる。

**How to apply:**
- 渡す前に Claude が同じ URL を実際に開き（curl/CDP）、目的の画面（登録フォーム等）が返ることを確認して `[TESTED-LIVE]` に書く。
- Doc 内のリンクは gdoc-publish の read-back（href 完全一致）が通るまで渡さない。失敗は exit 1 を尊重し、Docs API を使える状態にする（DWD scope / API 有効化）か修正してから再実行。
- 期限付きリンクは期限をコード出力から取り（手計算禁止）、人向けは7日以上。期限切れ時は自動再発行して同じ Doc を更新する。
- 機械ゲート: keyserve 登録リンク7日は 2026-11-12 に main（b6c8d19）へ入れ本番デプロイ済み。Docs API はプロジェクト aujust-sales-automation で有効化済み（gdoc-publish が正規経路で read-back）。doc-readback-gate（Stop）と gdoc-publish の HTML export リンク検証は未実装（scratchpad task-r-url-handoff.md、実装レーン待ち）。
- 2026-11-12 再発: 11/11 発行のリンクを kim が 11/12 16:47 に開き、また24h期限切れ。2回目の時点でも期限延長が未デプロイだった＝「実装レーン待ち」で止めると同じ事故が続く。人が触るものの修正は他の改善より先に、最小差分で即日入れる。
- WebAuthn の確認ダイアログ（「パスキーを作成」「続行/OK」）で OK を押さないと「認証に失敗しました」になる。案内文に「確認画面が出たら続行/OK」と必ず書く。

関連: [[project-knowledge-lock]] [[feedback-minimize-user-work-absolute]] [[feedback-handoff-regret-root-cause-every-time]]
