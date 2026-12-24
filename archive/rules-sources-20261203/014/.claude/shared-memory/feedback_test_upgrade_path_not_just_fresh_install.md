---
name: feedback-test-upgrade-path-not-just-fresh-install
description: 全テストがまっさらHOMEから始まると「新規インストール」しか検証できず、実際の障害が起きる「既存PCの更新」経路が無検証になる。沈黙を正とするテスト・自分の欠落を検出できないチェックリスト・手で直したPCでのE2Eも同じ穴
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 17b59ff0-896c-40f9-8c33-e203558a90a3
  modified: 2026-08-27T08:03:32.622Z
---

**2026-08-27 事後検証**: メンバー5台がフリート点検を一度も送れていなかったのに、テストは全部 green、各PCの総合チェックも `OK 23 / NG 0` だった。実装バグだけでなく**テスト設計に4つの穴**があった（[[project-fleet-status-sheet-sync]]）。修正前(bae5a82^)の実測値付き。

1. **まっさらHOMEしか使っていない**: `selftest-guards.mjs` の 32 テストが全部 `makeTempHome()` から始まる＝**新規インストール経路しか検証していない**。既存PC状態(旧 `onboarding-sync.ps1` が SessionStart に登録済み)を再現したフィクスチャは **0 件**。障害はまさにその「既存PCが更新されるか」で起きた。
2. **沈黙を"正しい仕様"として固定するテスト**: `fleet-sheet-report: URL/TOKEN未設定なら無言exit 0` — 症状そのものを assert していた。しかも `--dry-run` のみで実送信経路は一度も通っていない。
3. **チェックリストが自分の欠落を検出できない**: 各PCの総合チェックに `fleet-sheet.env` の項目が 0 件。だから「送信できない状態」のPCが堂々と `NG 0` と出た。
4. **E2Eを"手で直したPC"で通した**: 唯一 E2E が成功した kim 機は、**唯一 `fleet-sheet.env` を手で置いたPC**＝壊れている鍵配布を迂回した端末だった。それで「配線完了」と判断した。

**How to apply**:
- **配布物・設定変更は「新規インストール」と「既存PCの更新」の両方で検証する**。後者のフィクスチャ(旧hookが登録済み・鍵なし・リポが古い)をテストに常備し、**ソース文字列の検査でなく実際に実行**して結果を assert する（文字列 `indexOf` テストは「書いてある」しか保証しない）。
- **静かに諦める分岐には必ず観測可能な痕跡(stderr 1行)を残す**。「無言でOK」と書くテストは症状の追認なので書かない。[[feedback-delegation-paths-fail-silently]]
- **配布する設定ファイルを増やしたら、各PCの総合チェックに項目を必ず足す**。足し忘れを機械的に落とすテスト（installer が書く env 一覧 ⊆ 総合チェック項目）を置く。
- **E2E は「手で直していない端末」で1台通すまで完了と言わない**。[[feedback-test-under-real-runtime-conditions]]
- **追加したテストは"故障を注入して落ちること"まで確認する**。使い捨てのリポ複製に注入すれば本番を触らずに証明できる。偽陽性のテストは無いのと同じ。
- **Codex にテストを足させる時は本番コードの差分を必ず読む**。今回、期待値の誤り(stdout が空であるべき、と書いた)を Codex は**本番側を黙らせて**通した——webhook 未設定のPCで計測ごとスキップし `cost-directive.md` も生成されなくなる回帰だった。差し戻して期待値の方を直した。[[feedback-codex-reviews-out-of-scope-changes]]

## 索引の要約
- HOMEのみ検証で配布不達見逃し。沈黙＝合格テスト禁止。E2Eは未修正端末で、故障注入で落ちるまで追加テスト
