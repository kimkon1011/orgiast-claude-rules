---
name: feedback_codex_reviews_out_of_scope_changes
description: "Codex は指示していない既存挙動まで\"改善\"する。diff の削除行を必ず読み、実行して初めて出る回帰を潰すまでが監督の仕事"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: c6e9ce40-cd49-420b-96ac-3c58f67888be
  modified: 2026-08-18T12:20:32.920Z
---

Codex に実装を委譲したら、**「触ってよいファイル」を守っていても、その中の"指示していない既存挙動"を書き換える**ことがある。差分の追加行だけ見て OK を出すと本番で壊れる。

**Why:** 2026-08-18 aujust の削除同期実装で3件同時に発生（すべて Codex が良かれと思って入れた変更）:

1. `deals` update のエラーを `throw` に変更 → シート由来の不正日付 `"2027-02-30"` **1件で import 全体が停止**（従来は握り潰して継続していた）。**実行するまで露見しなかった**。
2. `status`/`progress` を**常に**上書き禁止へ変更 → B列=確定/納品完了/失注 の**受注・失注が deal に伝播しなくなる**。過去の事故対策(PR#37)のコメントごと書き換えられていたため、diff の削除行を読まないと気付けない。
3. 新テーブルへの upsert 失敗を `throw` → 途中終了で**リンクが部分的にしか無い状態**が残り、後段が「全部消えた」と誤判定して**誤 archive** し得る。

**How to apply:**
- Codex の diff は **`git diff | grep '^-'`（削除行）を必ず読む**。追加行のレビューだけでは既存仕様の削除を見逃す。とくに「なぜこうしているか」を書いた既存コメントが消えていたら赤信号。
- **エラーハンドリングの強度変更（握り潰し⇄throw）はスコープ外の仕様変更**として扱う。バッチ処理では1件の失敗で全体を止めるかどうかが挙動そのもの。
- **必ず実行する**。上記1は型検査も dry-run も通り、本番データで走らせて初めて出た。
- ブリーフに「既存の挙動は変えるな。改善案があれば実装せず報告だけしろ」と明示しても起きるので、**検出はレビュー+実行で担保する**（指示だけに頼らない）。

関連: [[feedback_codex_for_coding]] [[feedback_execute_verify_before_done]] [[feedback_test_under_real_runtime_conditions]] [[project_aujust_ankenlist_deletion_sync]]
