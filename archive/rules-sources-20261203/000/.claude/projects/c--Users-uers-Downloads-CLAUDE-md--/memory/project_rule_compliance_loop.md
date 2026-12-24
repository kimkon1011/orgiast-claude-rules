---
name: project-rule-compliance-loop
description: ルール遵守監査ループ(orgiast-claude-rules/tools)。すり抜け検出・検出器の精度検証・沈黙の可視化。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: b5eebc8b-3391-4466-bf26-ca0a2e4a9cb9
  modified: 2026-08-30T00:00:58.117Z
---

kim 指示 (2026-08-28):「ルール化したモノが実行されないことが多いので、それをチェックして改善をループで回す仕組みを作って」。PR #109 / #114 でマージ済み・全PCへ配布。

**構成**（`~/Downloads/orgiast-claude-rules/tools/`）
- `handoff-quality-gate.mjs` … Stop hook。`[手渡し判定]` の構造検査。旧 `manual-handoff-detector.ps1` を置き換え（旧は `.bak-20260828-superseded` で保存、削除禁止）
- `rule-compliance-loop.mjs` … transcript 走査。`--apply` で `~/.claude/rule-enforcement.json` を書く（既定 dry-run）
- `rules-registry.json` / `automation-routes.json` / `rule-detectors.mjs` / `rule-detector-precision.mjs` / `fixtures/rule-samples.jsonl`
- `install-handoff-gate.mjs` … settings.json 登録の冪等インストーラ（`--apply` 必須）
- 仕様: `SPEC-rule-compliance-loop.md`

**設計上の要点（変更時に壊しやすい）**
1. `enforcement: block` は「通れなくする」ではなく「**通る条件を厳しくする**」（経路3→4件・却下1→2件）。`forceAll` は正当な品質手渡しまで塞ぐので**復活させない**。
2. **未検証の検出器は block へ昇格させない**（`validation.status` / `minPrecision`）。初回実データ実行で5ルール全部が誤検知で block になったため入れたフェイルセーフ。
3. すり抜けは **ledger に `passed` 記録が実在するもの限定**。記録が無い違反は「計測不能」として分けて出す。「0件」と「計測不能」を混同しない。
4. gate/ルール自体を説明する応答を違反に数えない（引用・コードブロック・gate語彙の近接を「言及」として除外）。これが無いとルール整備作業が自分の gate に止められる。
5. `delegate-implementation` は `detect.mode: "delegated"`。委譲率の実測と強制は `cost-work-loop.mjs` が担当（二重計測を避ける）。
6. 起動判定は必ず `is-entry.mjs`。素の `process.argv[1]` 比較はジャンクション環境で外れて CLI が無言になる。
7. 不正入力・空入力は `catch{}` で捨てず stderr 警告 + `handoff-gate-skips.jsonl` に記録。レポートに件数を出す。
8. ループ自体の死活は `cron-liveness-check.mjs` が監視（2日停止で🚨、スキップ7日3件以上で🚨）。

**未配線**: 定期実行。`nightly-batch.ps1` が他セッションと競合したため remote 版を維持した。`rule-compliance-report.mjs` の自己駆動で対応予定。

関連: [[feedback_handoff_only_for_quality]] [[feedback_checker_model_wrong_not_data]] [[feedback_gate_what_you_measured]] [[project_cost_work_loop]]

## 索引の要約
- すり抜け検出/精度検証/沈黙の可視化。触る前に読む
