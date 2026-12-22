---
name: project_booth_caselist_columns_a_to_x
description: ブース制作アプリ「案件一覧」シートは A〜X の24列が使用中（O〜X は進捗・顧客コンテキスト・打合せ）。新しい列は Y 以降に足す
metadata:
  node_type: memory
  type: project
  originSessionId: 208bb4e3-803c-454e-b612-ce93a9178235
  modified: 2026-11-22T02:15:40.143Z
---

2026-11-22 に Sheets API で本番シート（1mEa2mLEz0fv7RJIjRu9XsdwzJ-J-DcWw_E0Hyl7ll5A の「案件一覧」）の1行目を実測した。A〜N の基本列に続き、O 残タスク / P 済タスク / Q 不要タスク / R 進捗率(%) / S master同期日時 / T 顧客コンテキスト / U 次回打合せ日時 / V 顧客メール / W 打合せイベントID / X 前日下書き済。PR #87 の請求書区分・発行済みは Y・Z に置いた。

**Why:** コードの CASE_LIST_HEADERS は A〜N しか持っておらず、Codex が O・P を「空き」と思い込んで Q・R に請求書列を置き、そのまま出せば進捗率を毎回上書きするところだった。列の空きはコードではなく本番シートで判定する。

**How to apply:** 案件一覧に列を足す・列番号を使う変更は、着手前に本番シートの1行目を読み、空き列を確かめる。指示書にも実測ヘッダーを貼る。関連: [[feedback_gas_prod_diverges_from_git_pull_before_push]]
