---
name: feedback-never-rerun-full-reimport-job
description: 全件再取込+dedup がセットになった夜間ジョブを短時間に2回走らせると、1回目のdedupが2回目のimportの照合を壊して大量の重複/復活を作る。aujustで442件・売上¥6.45億の幻案件を作った
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4cdc41ee-b523-47e6-b90a-6513d2feca68
  modified: 2026-08-26T13:17:30.283Z
---

**「全件再取込 → dedup/archive」を1本のワークフローに持つ夜間ジョブを、検証目的で日中に追加実行してはいけない。**
1日1回を前提に設計されているので、短時間に2回走らせると **1回目の dedup が状態を変え、2回目の import が既存レコードを照合できなくなって大量に新規作成する**。

**Why（2026-08-26 実害）**: `aujust-sales-automation` の `nightly-data-sync` を
性能実測のため 11:47Z と 12:36Z の**50分間隔で2回** `workflow_dispatch` した。

| run | `Import from deal-info sheet` の結果 |
|---|---|
| 8/23 定期（baseline） | `inserted=4 / updated=1293` |
| 1回目 11:47Z | `inserted=8 / updated=1290` |
| **2回目 12:36Z** | **`inserted=442` / updated=855** |

2回目が **442件の deal を新規作成**し、そのうち **343件は過去に意図的に archive されていた案件の復活**だった
（`analytics-exclude` / `estimate-amount-sync` / `resync-master-2026-07-27` で除外済みのもの）。
**未archive の幻案件 442件・売上合計 ¥645,362,861** が営業アプリに出る状態になり、売上集計を直接汚した。
例: `deal-info/案件一覧!18` の売上 ¥18,204,413 の案件（8/03 に除外済み）が再び有効化。

**機構**: 照合は `deals where customer_id = ?` の候補から案件名で突き合わせる方式。
1回目の `Dedup customers`（会社名 normalize + 同人判定でマージ）が customer を寄せたため、
2回目の import が解決した `customer_id` の配下に既存 deal が無くなり、archive 済みのものも見えず insert に落ちた。
両 run とも uid フェーズは同一（`新規採番=0 alive=1160 excluded=3`）で、
**どちらも「uid が63件重複／余剰219行」でリコンサイルを中止**していた（GAS書き戻し由来の既存問題。この保護があるので archive 側の暴走は起きなかった）。

**How to apply**:
- **性能実測のために本番の夜間ジョブを日中に再実行しない。** 実行時間を測りたいなら
  ①ステップ単位の時刻を過去 run の `/actions/runs/{id}/jobs` から採る（追加実行ゼロ）
  ②スクリプト単体を `--dry-run` でローカル実行する
  ③どうしても実走が要るなら**次の定期実行を待つ**。
- 1回だけの追加実行は許容範囲でも、**同じジョブの2回目は禁止**。1回目の dedup/archive の副作用が2回目の入力になる。
- 追加実行する前に「このワークフローは冪等か」ではなく
  **「このワークフローは自分の出力を次回の入力にしていないか」**を見る（import→dedup→archive の連鎖はまさにこれ）。
- 事故後の巻き戻しは `archived_by` に識別マーカーを入れて archive する（可逆にする）。
  ただし**本番の一括書き込みは classifier がブロックする**ので、勝手に迂回せず user の判断を仰ぐ。

関連: [[feedback_execute_verify_before_done]] [[feedback_test_under_real_runtime_conditions]] [[project_aujust_sales_automation]]

## 索引の要約
- 幻案件442件・売上¥6.45億。1回目dedupが2回目import照合を破壊
