---
name: project_aujust_data_dedup_zero
description: aujust-sales-automation の案件データ重複ゼロ化プロジェクト。正本ルール docs/DATA_RULES.md と実装仕様 codex-task-dedup-zero.md（Phase 0〜5）。2026-09-11 実測の重複規模と根本原因の仮説。
metadata: 
  node_type: memory
  type: project
  originSessionId: 12102b1d-7f2c-45e4-8e11-211f18c0e3a7
  modified: 2026-09-11T02:22:14.333Z
---

# aujust 案件データ 重複ゼロ化（2026-09-11 起票・kim 指示）

kim 指示: 「統一したデータベースのルールが必要。営業自動化アプリで見積や実施計画を作るときに既にあるものを参照して重複チェック。定期的に重複チェックしてユーザーに修正を促す。案件一覧が常に正常になるように定期メンテナンス」

**根拠文書（リポジトリ内・先に読む）**: `docs/DATA_RULES.md`（正本・一意性・命名・書き込み権限）と `codex-task-dedup-zero.md`（Phase 0 根本原因停止 → 1 生成前ゲート → 2 マスター append 冪等化 → 3 定期スキャン＋Discord督促 → 4 マスター保守 → 5 初期清掃）。

## 2026-09-11 実測
- customers 10,341 中 正規化社名重複 311組/808件。`customers.code` 設定済み 0
- deals 7,010 中 **同一 plan_document_url 共有 784組**（下水道展2025大阪 Reブース ×48 / JIMTOF2024 Reブース ×48 / アトムストーリー様ブース制作 ×48 / 第76回西日本泌尿器科学会総会 ×27）。同一顧客×同一案件名 408組。event_date 空 1,221
- 案件一覧マスター（14RC6og1… `案件一覧` タブ 1,415行）: 同一実施計画URL重複 66組（隣接行ペア）、顧客名+案件名重複 40組、案件名空 10、納品日空 6、URL不正 2、`#REF!` あり
- **×48 が複数案件で一致 = 同期ジョブが毎回マッチングに失敗して新規 deal を作り続けている**（根本原因。Phase 0 で特定）

## 構造上の事実
- マスター I列以降（ｺｰﾄﾞ・案件名・納品日…）は各見積書 `管理画面（正式）!A2:AE2` の IMPORTRANGE。マスターを直接直しても戻る。正本は見積書「解説」シート
- 案件コード = `{希望納期YYMMDD}{customers.code}`（マニュアル: 社名イニシャル3文字。実運用は 3〜7 文字が混在 → 取り込みは `^[A-Z]{2,8}$`）
- 既存部品: `booth_customer_aliases`（approved/rejected）、`src/lib/customer-identity.ts`、`scripts/export-duplicate-candidates-to-sheet.mjs`、`master_row_links`（deal↔マスター行）、`src/lib/discord-post.ts postDiscord`
- Vercel cron は 60 秒制限。定期ジョブは GitHub Actions（`sheets-sync` と同方式）
- ファインスティールエンジニアリング: 人が付けたコード **FIN**、開催日 **2026-11-25**（主催者公式）。customers 2件（5fc49a8a / 363a7e9f）deals 2件（89710b98 / fc0becf4 _前金）が同じ実施計画書を指す → 名寄せが先

## 状態
- PR `feat/deal-code-manual-naming`（UUID断片→マニュアル準拠コード）は**未マージ**。理由: customer-code.ts のカタカナ対応表ハードコード（無意味なハッシュが恒久保存される）を Phase 1 で消してから
- 関連: [[project_aujust_sales_automation]] [[feedback_fallback_executor_report_is_unverified]] [[platform_pnpm_symlinks_msys_paths_break_windows_node]]
