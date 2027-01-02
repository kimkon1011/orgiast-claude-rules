---
name: feedback-gas-file-eval-order-breaks-toplevel-refs
description: GAS はファイルをアルファベット順に評価する。別ファイルの定数をトップレベルで参照すると undefined になり、テストは緑のまま素通りする
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9d18f95d-0d3b-4d13-b27f-9013911dcbf2
  modified: 2026-08-28T12:08:36.543Z
---

GAS は `.gs` を**ファイル名のアルファベット順**に評価する。
`CloudLedger.gs` のトップレベルに書いた

```js
var CLOUD_TABS_ = { 'タブ': CLOUD_PROJECT_HEADERS_, ... };  // 定義は CloudLedgerLogic.gs
```

は、`CloudLedgerLogic.gs` より先に走るので**右辺が全部 undefined** になり、
実行時に `Cannot read properties of undefined (reading 'length')` で全機能が落ちた（2026-08-28 実測）。
`var` は巻き上げられて `undefined` になるだけでエラーにならないので、
**キーは3つあるのに値だけ undefined のオブジェクト**という、気付きにくい形になる。

**Why:** Node のテストは `vm` に全ファイルを**自分の決めた順**で流し込むので、
Logic を先に読めば当然通る。つまり**本番でしか起きない壊れ方をテストが再現していなかった**。
このときのテストは、さらに `var CLOUD_TABS_ = …` を1行版へ差し替える細工まで入れていて、
実装の欠陥を積極的に隠していた。

**How to apply:**
- **別ファイルの値をトップレベルの `var` で束ねない。** 呼ばれた時点で組み立てる関数
  （`function _cloudTabs_() { return {...}; }`）にして、評価順に依存させない。
- GAS のロジックをテストするときは、**本番と同じ順（ファイル名のアルファベット順）**で
  `vm.runInContext` に流す回帰テストを1本置く。
- テスト側でソースを書き換える細工（`source.replace(...)`）を入れたら、
  **それが何を隠しうるか**を必ず考える。書き換えないと通らないなら、直すべきは実装のほう。

関連: [[project_cloud_ledger_sheet]] [[feedback_test_under_real_runtime_conditions]]
[[feedback_llm_stub_tests_hide_prompt_defects]]
