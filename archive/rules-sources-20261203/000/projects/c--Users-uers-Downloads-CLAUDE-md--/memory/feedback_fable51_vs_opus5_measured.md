---
name: fable51-vs-opus5-measured
description: 同一ルーティンタスクの統制実測（2026-09-14）で Fable5.1 は Opus5 に対し出力1.88×/時間1.73×/API実費2.62×で品質引き分け。Fable を日常業務に使わない現行レーン制の数値根拠
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b08b65e8-50dd-405b-b3fd-bc2a5539d765
  modified: 2026-09-13T16:48:25.142Z
---

# Fable 5.1 vs Opus 5: ルーティンタスクでは Fable の優位が出ない（実測）

2026-09-14、同一プロンプト（3バグ埋め込み Node.js コードレビュー＋設問・日本語）を
`claude -p --output-format json --setting-sources project`（同一ハーネス・user設定除外・n=1ずつ）で実測:

- 品質: 両者シード3バグ3/3検出・設問正解で引き分け
- 出力トークン 3,246 vs 6,097（**1.88×**）／実行時間 100.3s vs 174.0s（**1.73×**）／API実費 $0.248 vs $0.649（**2.62×**）
- 差の大部分は「出力の長さ」。Fable が詳細に書く傾向が単価2倍（$10/$50 vs $5/$25）と乗って効く
- 定額運用では $ でなく週間上限の消費速度が実害（7日実績 Fable 2,197k vs Opus 819k out／limit-drain 2026-09-10 と整合）

**Why:** 「上位モデルなら常に良い」は偽。ルーティン業務では品質天井に達した後、残る差は量と時間と枠消費。

**How to apply:** Fable は難局の設計・監督判定に限定（§1.16・実行レーン制どおり）。日常の読解・レビュー・実務は Opus/Sonnet レーン。ベンチ再実施時の生データと手順: `~/.claude/reports/fable-opus-bench-20260914/`。n=1・単一タスク種の限界あり（長期エージェント実装では未検証）。

関連: [[feedback-fable-limit-drain-2026-09-10]] / [[feedback-fable-consult-lanes]] / [[feedback_no_fable5_subagent]]
