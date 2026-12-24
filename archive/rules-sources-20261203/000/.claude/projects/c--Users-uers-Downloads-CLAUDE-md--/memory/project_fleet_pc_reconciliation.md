---
name: project_fleet_pc_reconciliation
description: フリート台帳「手書き16 vs 機械10」の差の正体（結合キー不在）と、1PC=1行・state 5値への突合設計。fleet-pc-map.json は証拠のみ
metadata: 
  node_type: memory
  type: project
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-09-08T14:11:58.544Z
---

kim の指摘（2026-09-08）:「手書き16台に対し自動取得10台。全PCの情報を自動回収できていない。解決して」。

## 差の正体（実測・`interaction-rollout.mjs --json` 26行）
「回収漏れ」1種類ではなく4種類が混ざっている。
1. **結合キー不在**: 手書き行は `pcName` のみ、機械行は `label`+`hostname` のみ。`fleet-liveness.mjs` だけが
   `fleet-pc-map.json` で結合し、`interaction-rollout.mjs` は未使用（参照0）。同じPCが2行に見える
2. **結合漏れ候補**: 金功勇PC×2（手書き重複）↔ kim-PC(DESKTOP-2D0R4LI) / 古川PC(古川未歩)↔古川龍慶のノートブック
   （**名が違う→同一と断定不可**。候補として出すだけ）
3. **手書き側の欠落**: nishi-PC(DESKTOP-04U31RG) は機械側のみ。手書き一覧も完全ではない
4. **導入済み未報告**: 作業用999（2026-09-03 に導入完了を kim スクショで実機確認。fleet-sheet.env 未取得 →
   PR #285 の鍵自己修復が `fleet-poller` 03:15 の `onboarding-sync --force` で効く見込み）
5. **本当に未導入/電源off**（約10台）: 誰かがそのPCで配布コマンドを1回流すまで**機械回収は物理的に不可能**

## 設計（Codex へ委譲・branch `feat-fleet-reconcile`）
- 結合ロジックを `tools/fleet-pc-identity.mjs` に共通化し、liveness と rollout の両方から使う（二重実装禁止）
- 各PCに state 5値: `reporting` / `installed-pending`（map に installedAt あり・未報告）/ `never-reported` /
  `machine-only`（手書き行なし）/ `stale`（3日超）。集計は **1PC=1行の台数**で出す
- 手書き同名の重複は `duplicate-manual-rows` で列挙（消さない。kim のデータ）
- 対応候補（名字一致 / person 一致）は**表示のみ**。確定は kim の明示回答だけ

## fleet-pc-map.json の鉄則（`_note` に明記・過去に実害）
**証拠があるものだけ書く。推測で結合すると他PCのシート行を奪う。** 証拠 = ①報告本文の `🖥 hostname=` ②ラベル名がシートD列と一致
③申告日と同日のラベル初登場 ④kim の明示回答。今回の追記は 作業用999（installedAt, 証拠=kim スクショ）と nishi-PC の `_gap` の2件のみ。

## 進捗（2026-09-08）
- **PR #317 マージ済み**（CI 全緑）。夜間バッチが実際に読む `~/Downloads/orgiast-claude-rules` にも4ファイル反映し、
  実出力「PC 台数 20: reporting 4 / installed-pending 1 / never-reported 15 / stale 0（うち手書き行なし 6）」を確認
- 実装は Codex が fallback 切替前にコミット済み（a19102a）。fallback(GLM) は「変更なし」と報告したが、それは**既に
  コミット済みだったから**。`git status` が空でも `git log gh/main..HEAD` を見ること
- **レビューで欠陥を発見・修正**: 1コミット目は `machine-only`（手書き行なし）を state の最優先にしたため、実際に報告中の
  3台が reporting に数えられず「reporting 1」と出た（実態4台）。**「手書き行が無い」と「報告が来ている」は別軸**で、
  片方が片方を隠してはいけない。さらに同じ判定が2ファイルに複製されていた（共通化の指示が半分だけ守られた）。
  → `fleetRowState(row, nowMs, { liveWithinMs, parseTime })` を共有モジュールに1本化、`manualRowMissing` を別フラグに。
  `parseTime` は呼び手の時刻解釈（rollout=JST表記→UTC / liveness=timeOf）を渡す。共通側で独自解釈すると3日境界がズレる
- 残り: ①2026-09-09 03:15 以降に作業用999 が installed-pending→reporting へ変わるか実測 ②候補3件（古川PC↔古川龍慶… /
  金功勇PC↔kim-PC / kimko-PC）を kim に1回だけ DM で確認 ③nishi-PC の手書き行追加は kim の台帳（勝手に書かない）

## 「解決」の定義
台帳が「PC 台数 N: reporting a / installed-pending b / never-reported c / machine-only d / stale e」と出れば、
残る c 台は**インストーラ1回実行が必要な物理作業**として明示される。それ以上の機械化は存在しない
（エージェントの無いPCから情報は取れない）。

関連: [[project_distribution_redesign]] [[project_fleet_liveness_classification]] [[project_orgiast_keyserve]]
[[feedback_distribution_reaches_which_repo]]
