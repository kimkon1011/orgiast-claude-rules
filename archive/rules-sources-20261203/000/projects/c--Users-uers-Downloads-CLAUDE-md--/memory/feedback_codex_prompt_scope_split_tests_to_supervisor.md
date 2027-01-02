---
name: feedback-codex-prompt-scope-split-tests-to-supervisor
description: "Codex 委譲が timeout(exit 124) で返る主因は指示書の物量。テスト作成を指示書から外して監督が書くと、同じ 480 秒で本体まで書き切れる（P-0147 実測で 2 回目の再発）"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2026-09-25-15
  modified: 2026-09-24T19:42:55.868Z
  count: 2
---

`codex-do.mjs --timeout 480` に「本体 + カタログ + フィクスチャ + テスト + 生成doc」を全部要求すると、
Codex は **本体まで書いた所で timeout（exit 124）** になり、テストと doc が残る。

実測 2026-09-25（P-0147 report-automation・auto-session-tree）:
- 指示書は 7 ファイル・export 関数 14 個・テスト 16 項目を要求
- 480 秒で返ってきた成果物 = `report-automation.mjs`(320行) / catalog / fixtures / results.json のみ
- 残った **テストと doc は監督が 5 分で書き切れた**（テスト 21 件作成 → `node --test` 21/21 pass）
- 前回 P-0148（`model-relay.mjs`）でも 420 秒 timeout で同型。**2 回目の再発**

**Why:** §1.18 の分担は「実装=Codex・検証=監督」なのに、指示書にテスト作成まで入れると
Codex の予算が本体以外に食われ、**監督がやれば数分の作業で委譲全体が timeout する**。
timeout 秒を伸ばす方向（600 秒上限）では物量が増えるほど破綻するので、**物量を削る**のが正しい対策。

**How to apply:**
1. 指示書の完了条件から **テストファイルの作成を外す**。Codex には「本体 + カタログ + フィクスチャ」だけ渡す。
   テストは監督のタスクリストに最初から入れる（`node:test` で 20 件程度なら数分）。
2. 生成 doc は Codex に手書きさせない。**`--write` を監督が実行して生成**し、`--check` で緑を確認する
   （doc を手書きさせると書式がずれて `--check` が落ちる）。
3. timeout は 600 秒未満（ヘッドレスは背景化＝ターン終了で kill されるため）。**480 秒のままでよい。**
4. 指示書に期待値（金額・件数など）を書くときは、**必ず監督が実装出力と検算してから**テストに固定する。
   今回 `spring-booth` の受注額を ¥5,400,000 と誤記（正: ¥4,500,000＝別月のディールを混入）していたのを、
   `--run` の出力と突き合わせて発見した。
5. timeout で返っても **成果物の有無を先に見る**。「timeout=失敗」と即断しない。

関連: [[feedback-codex-delegation-needs-deps-preinstalled]] [[feedback-codex-exec-hangs-on-stdin]]
[[feedback-handoff-regret-root-cause-every-time]] [[feedback-classifier-coexistence-bash-rules]]
