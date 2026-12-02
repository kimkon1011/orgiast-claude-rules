---
name: project_booth_estimate_update
description: ブース制作アプリ「🔁 見積を更新する」(Phase_EstimateUpdate_generate)。2026-09-30 実装・2026-10-03 C0036 で本番 ok:true。設計の確定事項と本番で踏んだ罠
metadata:
  node_type: memory
  type: project
  originSessionId: ca0e34e8-78c3-4590-95a8-4cd463037134
  modified: 2026-10-03T13:34:08.607Z
---

kim 依頼（2026-09-30）: 議事録・メール・D制作フォルダの預かり見積から見積の更新案を見積 SS 内の別シートに作り、管理画面にそのまま貼れる形にする。原価も最新化し、お客様向け説明文もシート内に作る。実装 Codex／設計・検証は監督。

## 導線と出力
- 実行パネル sales 段 `🔁 見積を更新する (議事録・メール・預かり見積から)` → `Phase_EstimateUpdate_generate(caseId, pastedText)`（貼付欄＝追加指示）。重い機能（台帳自動実行から除外）。
- 出力は **最新の自社見積 SS（名前に `_見積_`）の中**: `Claude_見積更新案_MMdd_HHmm`（明細シート「見積」の複製。A〜G を元の行位置に値で書く＝「見積」シートの同じ位置へ値貼付で反映。削除は同位置を空欄。右側に 変更/変更前/根拠/原価/行粗利 の補助列。上部フィールド案も補助エリア）と `Claude_お客様説明文`（件名＋本文）。
- 原価台帳 `Claude_原価粗利`（zissi）は直接書かず、末尾で `_CostProfit_enqueue` で更新させる（二重計上防止）。

## 本番で確定した設計（6回の実行で潰した順）
1. 「管理画面（正式）」は上部フィールド専用。明細見出し（カテゴリ/項目/単価）は別シート → `_Estimate_findDetailHeaderRow` を SS 全体に。
2. `cachedContext` に空文字が混ざると Claude API 400 → `ClaudeClient_call` で空ブロックを除去（全 Phase に効く）。
3. **LLM に「現行の全行を順序どおり返せ」は成立しない**（10行→28行）。`rowIndex` 突合・言及なし行は自動据置・不明 rowIndex は無視して確認事項。
4. **明細は元の行位置に書く**。見出し直下から詰めるとテンプレのガード行（17〜19 行目）とズレて B/E 列が落ち、SUM 範囲も壊れる。新規は現行最終行の直後に 1 回だけ挿入。
5. read-back は正規化比較＋非致命（`verify.mismatches`）。成果物を書いた後の記録系（確認事項/成果物/touch）は best-effort（`postErrors`）。C0036 は ConfirmationSheet の DriveApp 拒否が毎回出る（案件フォルダ権限・未調査）。
6. 顧客文の理由は `customerReason`（LLM に別フィールドで書かせる）。`reason` は社内向け。ガード語: 原価|粗利|仕入|発注先|利益|マージン|要確認|未読込|未確認|確認必要|社内 ＋ 原価出典の仕入先名。該当行は削除して確認事項へ。

## 検証手段
- Drive cmd queue で `Phase_EstimateUpdate_generate` を投入 → 3〜6分 → `result_*.txt`。シートの中身は Drive MCP の read では取れないので `_debug_readCellsBySs(ssId, sheetName, a1Range)`／`_debug_listSheetsBySs(ssId)` を投入して読む（result が空なら download_file_content の base64 復号）。
- 本番反映は [[feedback_booth_stage_push_from_prod_pull]]。codex-do の read-only 警告は untracked だけの時に誤検知 [[feedback_codex_do_readonly_warning_false_positive_untracked]]。

## 残課題
- 複製シート M18（ガード行）に #REF!（元シートの M 列は空）。
- LLM の明細構成は実行ごとに揺れる → 更新案は人がレビューする前提。説明文の変更一覧は長い（28行）。
- 自社見積が無い案件（C0041 等）は「先に見積書を作る」で止まる（仕様）。
