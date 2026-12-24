---
name: feedback_check_source_ledger_before_working_stale_todo
description: next-session.mdの残TODOに着手する前に、それが外部台帳(ai-news-proposals.jsonl等)由来なら台帳側の現在ステータスを先に確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f710152a-58e8-4048-acd1-ed46ed2f4e76
  modified: 2026-09-09T21:56:55.987Z
---

next-session.md の残TODOが `[AIニュース提案 P-xxxx]` のように外部台帳(`~/.claude/ai-news-proposals.jsonl`)由来の項目を指している場合、着手前にまずその台帳側の現在の `status`/`verdict`/`adopt` を確認する。next-session.md 側の記載は更新が漏れて古いまま残ることがある。

**Why:** 2026-09-10、次セッション開始時にP-0011(Codexの5時間制限調査)をこのセッションの目的として選び、Web調査エージェントを1本走らせて結論を出したが、実際には前日2026-09-09 18:32に別プロセス(openrouterによる夜間トリアージ)が同じproposalを既に`status:"done"`,`verdict:"confirmed"`,`adopt:true`で確定していた。next-session.md側だけが更新されずに「未消化」のまま残っていた。調査自体は無駄にはならなかった(内容が一致することの追加裏付けにはなった)が、先に台帳を1回grepしていればWeb調査エージェントを丸ごと省略できた可能性が高い。

**How to apply:** next-session.mdの残TODOが「[AIニュース提案 P-xxxx]」「[delegation-health:xxx]」等、外部の自動生成台帳/JSONLファイルを参照する形式の項目を拾ったら、着手(Web検索・Agent委譲・実装着手)の前に該当台帳ファイルをGrepしてstatusを確認する一手間を先に挟む。既に解決済みなら次セッション作業としては「next-session.mdの記載を最新化するだけ」で完了とし、無駄な調査/実装委譲をしない。
