---
name: feedback_gas_script_run_cannot_return_date
description: google.script.run は Date を運べない。シートの read-back をそのまま返すと「保存できているのに送信失敗」になる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 56e2a87f-d3aa-4bd3-b704-7c51029e6239
  modified: 2026-08-27T05:04:43.090Z
---

`google.script.run` の legacy converter は **Date を引数にも戻り値にも運べない**（公式の prohibited type）。戻り値に Date が1つ混ざると、サーバー側は成功しているのに**成功ハンドラが falsy を受け取る** → フロントの汎用文言（例「送信に失敗しました」）だけが出る。失敗ハンドラは呼ばれないので、例外を探しても何も見つからない。

**Why**: ブース制作アプリの「🐛不具合・要望を報告」ダイアログで実際に起きた（2026-08-27 修復）。`appendRow` に `'yyyy-MM-dd HH:mm'` という**文字列**を渡しても、Sheets は「人が入力したのと同じ」パースをするので**セルには Date が入る**。そのため `getRange(...).getValues()[0]` の read-back をそのまま戻り値に載せた瞬間に Date が混ざった。**行は記録済みなのに毎回「失敗」表示**＝ユーザーが再送信して同じ報告が重複する構造でもあった。

**How to apply**:
- `google.script.run` の戻り値は **文字列/数値/真偽値/配列/プレーンobject だけ**にする。シート由来の値は `Object.prototype.toString.call(v)==='[object Date]'` を見て `Utilities.formatDate` で文字列化してから返す（`instanceof Date` は実行コンテキストを跨ぐと落ちることがある）。
- サーバー関数は全体を try/catch し `{ok:false, error:<実メッセージ>}` を返す。throw して失敗ハンドラに任せると、上の falsy ケースと見分けがつかない。
- 「保存はできたが戻りだけ失敗」は再送で重複を生むので、**クライアント生成の submitId を1列持って dedup** する。
- 症状の切り分け順: フロントの文言をコード内 grep して**どの分岐か**を先に確定する（成功ハンドラ内の汎用文言なら例外ではない）→ 記録先を read-back して**行が入っているか**を見る。
- モックした google.script.run のテストではこの穴は絶対に見つからない（[[feedback_llm_stub_tests_hide_prompt_defects]] と同型）。テスト側で **appendRow が date-like 文字列を Date に変える**実 Sheets の挙動を再現し、戻り値を再帰的に走査して Date/function/undefined が無いことを assert する。

関連: [[project_booth_app_feedback_and_learning_loop]] [[feedback_gas_formula_cache_recalc]] [[feedback_test_under_real_runtime_conditions]]

## 索引の要約
- 保存済で送信失敗。appendRowはdate-like文字列をDate変換。戻り値は文字列+submitId dedup
