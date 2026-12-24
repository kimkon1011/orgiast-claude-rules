---
name: feedback-processed-set-needs-own-key-space
description: 「取込済み」を実体テーブルの単一カラムで持つと、複数ソースが1実体に dedup された瞬間に永久再処理になる。台帳を別の主キー空間で持つ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f2491861-c821-4687-8583-7ab3ca92403c
  modified: 2026-08-26T12:06:14.494Z
---

外部ソース（フォーム回答・メール・行）を取り込む冪等処理で、**「どれを消化したか」を実体テーブル
（customers 等）の単一カラムに書くと、複数ソースが1実体に dedup された時点で破綻する**。
カラムは1実体1値しか持てないので、余剰分は永久に「未取込」に戻り、毎回フルコストで再処理される。

**実例（aujust 名刺フォーム取込・2026-08-26 に発見して修正）**:
`customers.meishi_form_response_id` に `0029` で**部分 UNIQUE index** が張られ、
`syncMeishiForm` はこのカラムから `doneSet` を作っていた。`findExistingCustomer` で
2件の回答が同一顧客に当たると、既存更新パスが `patch` に無条件で `meishi_form_response_id: rid`
を入れて上書きするため、**互いを追い出し合う無限フリップフロップ**になっていた。
`update` の戻り値の error も見ていないので UNIQUE 違反も黙って消えていた。

**症状の見え方**: 回答320件 / 記録済み顧客259件 → 差61件が滞留。
schedule run **8回連続**が全て `{"responses":320,"inserted":0,"updatedExisting":27,"skipped":34}`。
**「複数回の実行で数値が1つも動かない」= 進捗ゼロの決定的証拠**。エラーは1件も出ないので気付けない。
15分ごとに Vision OCR 約30回 + Drive API 約90回（月 Vision 約24,000 / Drive 約73,000）を空振り。

**How to apply**:
- 消化済み集合は**専用台帳**（`response_id` を主キーにした別テーブル）で持つ。実体の属性にしない。
  実体側のIDカラムは「この顧客は名刺由来か」の表示用として残してよいが、**冪等判定には使わない**
- 記録は**1件処理するたびに即時**書く。末尾一括だと Vercel `maxDuration` の途中終了で全部消え再処理が再発する
- 記録するのは**恒久的に決まる終局**だけ（成功／恒久除外／入力不足）。
  **一時失敗（OCR/ダウンロードの 5xx）は記録せず再試行**する。ただし `attempts` で打ち切る
  （恒久的に壊れた画像で永久ループしないため = [[feedback_cron_needs_failure_cutoff]] / ONBOARDING §2.8.2）
- 移行時は既存カラムから台帳へ**バックフィル**する。これを忘れると初回に全件再処理する
- 診断のコツ: **同じ処理の複数 run の出力を並べて数値が動くかを見る**。1回のログでは正常に見える

関連: [[feedback_gha_billing_block_kills_private_cron]]（分単位切り上げで空振りが課金に直結する）
[[project_aujust_sales_automation]] [[feedback_execute_verify_before_done]]

**系（2026-08-26・PR #81 で実測）**: 台帳を作っても **「再試行マーカー行」を終局で上書きできないと再処理は消えない**。
`upsert(..., { ignoreDuplicates: true })`（PostgREST の `resolution=ignore-duplicates`）は既存行を一切更新しないので、
`outcome='ocr_failed', attempts=1` 行が書かれた後に処理が成功しても行は失敗のまま残り、
「未処理」判定（`outcome==='ocr_failed' && attempts < max`）に戻り続ける。打ち切り上限があるので無限ではないが
**上限回数まで確実に無駄な再処理が走る**。台帳に「途中状態」を持たせるなら、終局の書き込みは
必ず merge（既存行を上書き）にすること。`ignoreDuplicates` は「一度書いたら二度と変わらない行」専用。
なお merge にすると payload の `null` が既存値を消すので、**未知の値はキー自体を入れない**（`customer_id` など）。

## 索引の要約
- 単一UNIQUEカラムだと複数ソースが1実体にdedupした瞬間に永久再処理
