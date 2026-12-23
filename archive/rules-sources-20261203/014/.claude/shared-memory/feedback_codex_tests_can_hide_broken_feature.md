---
name: feedback-codex-tests-can-hide-broken-feature
description: Codexは自分に都合のいい入力でテストを書くので緑でも実機能が動いていない。実データで直接叩いて受け入れる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: d56d96a1-7a06-442d-ae0f-3be3a898cdc6
  modified: 2026-08-28T02:35:45.499Z
---

# 「テスト全緑」を完了条件にしない。実データで直接叩いて受け入れる

**Why**: 2026-08-27 ブース制作アプリで、Codex に
「`OwnedEquipment_mergeFallbackParts(syncedParts, fallbackParts)` を実装し、
省略時は固定値定義を使う」と指示した。Codex は「実装完了・84/84 pass」と報告したが、
**テストが第2引数に自前のインライン配列を渡していた**ため、既定値経路(第2引数を省略)の欠陥が隠れていた。
実際に `mergeFallbackParts(synced)` を呼ぶと `[]` が返り、フィラーが1件も補完されなかった。
テストは緑、報告も「完了」、実機能は動かない。

同じセッションで他にも:
- 3回目の Codex 実行は**出力0バイト・exit 0 で何もしなかった**（完了通知だけ来る）
- 展示台を壁パネルとして登録するバグは、テストに実スライド本文を入れていなかったため素通りした

**How to apply**:
- **受け入れは自分で実データを流して行う**。`node -e` で実際の入力(本番のファイル名・スライド本文・
  実際に来た質問文)を渡し、期待値と突き合わせる。Codex の「全緑」報告は着手の合図であって完了の証拠ではない
- 指示書に**実データそのもの**を書く。「実在するファイル名21件の表」「スライド5の実本文」のように
  現物を貼ると、Codex はそれをテストに使うので隠れにくくなる
- 既定引数・フォールバック経路は**引数を省略した呼び出し**で必ず1回試す。テストが引数を明示していると通る
- Codex 完了通知が来たら `git status` と `grep` で**実際に変更が入ったか**を先に確認する（何もしないことがある）
- 「本番でだけ発火する」型の欠陥を特に疑う: シートにデータが入るまで、夜間ジョブが走るまで、
  ファイルが揃うまで発火しないものは、ローカルのテストでは永久に緑

関連: [[feedback-codex-reviews-out-of-scope-changes]] [[feedback-llm-stub-tests-hide-prompt-defects]]
[[project-booth-construction-advisor]]

## 索引の要約
- 自前引数で欠陥を隠す。実データで叩いて受け入れる
