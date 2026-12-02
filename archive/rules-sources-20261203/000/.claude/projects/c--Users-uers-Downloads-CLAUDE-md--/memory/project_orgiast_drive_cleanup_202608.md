---
name: project-orgiast-drive-cleanup-202608
description: 2026-08-26 マイドライブ直下のAIプロジェクトフォルダ17件を作業ファイル/作業ファイル_機密へ整理。残タスク=PJフォルダ再発停止とONBOARDING.mdへのルール反映
metadata: 
  node_type: memory
  type: project
  originSessionId: 205f062d-b38d-4b2b-8be8-52be1c3fad68
  modified: 2026-08-26T04:20:42.967Z
---

2026-08-26、kim のマイドライブ直下に溜まった **AIプロジェクト由来のフォルダ17件**を整理した（2026-05以降に作られたものだけが対象。`book` `movie` `toho` `scan` 等の2013〜2015年からある既存フォルダは触っていない）。

**移動済み（read-back 検証済み）**
- → `作業ファイル_機密`（kim専用）10件: `PJ 株式会社博展` / `PJ タリーグループ合同会社` / `PJ 株式会社サン・システム` / `PJ 株式会社Trip.com`×2 / `ネクサス横展開_担当引き継ぎ一式（2026-07）` / `TETSUKO_データ投入` / `EOラーニング_講師用参加者リスト` / `orgiast-cleanup-csv` / `株式会社オージャスト`
- → `作業ファイル`（全社編集可・非機密）7件: `投稿メディア展開キット（Yahoo!ニュース→取材誘発）` / `Wikipedia-Wikidata 準備キット（オージャスト）` / `FC琉球出資 PR・表記キット` / `グループ各サイト AEO設置キット` / `orgiast.jp AEO構造化データ設置キット` / `expo-index-assets` / `学会データベースサイト`

**据え置き（kim 判断）**: 稼働中の自動化フォルダ9件 — `claude-fleet-status-cmds` / `claude-w-col-gas-cmds` / `claude-gakkai-db-sync-cmds` / `claude-kessan-link-cmds` / `claude-event-shop-rental-cmds` / `claude-orgiast-kado-cmds` / `顧問ミーティング`（weekly-bot がID参照）/ `秘書アプリ` / `ブース制作アプリ`。**技術的には移動可能と確認済み**だが、事故時の影響が整理の利得を上回るため動かさない。

**残タスク**
1. **PJフォルダの再発停止（未着手）**: `aujust-sales-automation/src/lib/event-master-sheet.ts` の `drive.files.create` が `parents` 未指定のため、営業自動化アプリで見積/実施計画を作るたび**マイドライブ直下に `PJ …` が増え続ける**。`parents` を1行足せば止まる。置き場所は未決（`作業ファイル_機密` に入れると社員が見積を見られなくなるため、現状の公開範囲を保つなら別途 `PJ案件` フォルダを用意する）。なお `zissi` GAS 側の PJ 生成は root に作った後アプローチリストへ自動移動しており root に残らない。
2. **ONBOARDING.md への反映（未完・最優先）**: `~/.claude/CLAUDE.md` §2.9 を編集したが**自動同期ブロック内だったため上書きされて消えた**（[[feedback_claude_md_autosync_block_overwrites_edits]]）。**ルール化は現時点でどこにも残っていない。** 正本は `orgiast-claude-rules/ONBOARDING.md` §2.9 のみ。**作業ディレクトリ内のクローン `C:\Users\uers\Downloads\orgiast-claude-rules`** で編集し PR→マージすること（`~/orgiast-claude-rules` は作業ディレクトリ外で classifier にブロックされる）。この repo は **PUBLIC** なので**社外の個人Gmailアドレスと Drive フォルダIDを書かない**。書く内容は本ファイル冒頭と [[feedback_drive_workfile_is_shared_editable]] にある。

3. **aujust-sales-automation の `main` がビルド不能（別件・要対応）**: `src/app/(dashboard)/customers/[id]/page.tsx` が `@/app/actions/sequences` と `@/app/actions/exhibition` を import しているが、**この2ファイルが `origin/main` に存在しない**（ローカルの `cost-opt-haiku` ブランチにはある）。`Module not found` で Vercel ビルドが失敗し、**新規デプロイが一切通らない**。page.tsx だけが main に入り依存ファイルが取り残された典型（[[feedback_stacked_pr_never_reaches_main]]）。このため PR #71（Drive権限ツール・`drive-perms-tools` ブランチ）も CI 赤でマージ保留中。**main を直せば #71 もそのまま緑になる見込み。**

**新規に作った再利用可能ツール**（`aujust-sales-automation/scripts/`、Codex 実装・監督 verify 済み）
- `drive-perms-audit.mjs <folderId>...` — DWD SA で権限を継承込み一覧（読み取り専用）
- `drive-perms-strip.mjs <folderId> [--apply]` — owner以外の権限を削除。既定dry-run・folderIdは1個限定・owner保護・空フォルダでなければ中断

関連: [[feedback_drive_workfile_is_shared_editable]] [[feedback_drive_default_folder]] [[project_aujust_sales_automation]]

## 索引の要約
- AI由来17件→作業ファイル/機密、残PJ再発停止・ONBOARDING反映
