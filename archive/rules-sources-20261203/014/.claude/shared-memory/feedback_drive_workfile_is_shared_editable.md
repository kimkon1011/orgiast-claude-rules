---
name: feedback-drive-workfile-is-shared-editable
description: Drive「作業ファイル」は全社員が編集可能な共有領域。機密は kim 専用の「作業ファイル_機密」へ。権限は MCP でなく DWD SA の permissions.list で確認する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 205f062d-b38d-4b2b-8be8-52be1c3fad68
  modified: 2026-08-26T03:51:11.383Z
---

Drive の標準置き場 `作業ファイル`（マイドライブ > 1project > AI合宿 配下）は **全社員が編集できる共有領域**。実測で権限13件: `syain@`(社員グループ)・`keiri2@`・`toho@`・`wedia@`・`manager@`・`airbnb@`・`common.users@` の各グループ、`shirakawa@`/`cr@`/`seisaku-team@`、および**社外の個人Gmail 1件**が **writer**（kim が意図的な共有と確認済み・2026-08-26）。閲覧でなく編集・削除ができる。

機密（顧客案件・個人情報・名簿・経営データ・録画・見積）は `作業ファイル_機密`（`1-YirplGpBAEIqMW-mtjJaPWFaI6qdRb2` / マイドライブ直下 / **権限1件=kim のみ**）へ。迷ったら機密側。

**Why:** 2026-08-26、kim から「AIプロジェクト用フォルダが散らかっているので全部『作業ファイル』へ移してよいか」と相談。マイドライブ直下も既に `orgiast.jp` ドメイン閲覧が付いていたので「移動しても公開範囲は変わらない」と思いきや、`作業ファイル` 側は**閲覧でなく編集**で、しかも社外アカウントを含んでいた。整理のつもりの移動が**全社員へ編集・削除権を配る操作**になるところだった。

**How to apply:**
- **権限確認に Drive MCP の `get_file_permissions` を使わない。** 直接権限しか返さず実態とズレる（`作業ファイル` で13件中2件しか返さなかった）。DWD SA 経由の `permissions.list` で見る → `aujust-sales-automation/scripts/drive-perms-audit.mjs <folderId>`。剥奪は同ディレクトリの `drive-perms-strip.mjs`（既定dry-run・`--apply`必須・owner保護・空でなければ中断）。
- **継承権限は子フォルダ側から削除できない**（Drive API が `The authenticated user cannot delete the permission` で拒否）。→ **機密を隠す目的で共有フォルダ配下にサブフォルダを作っても無意味**。kim専用の置き場が要るなら**共有された親subtreeの外（マイドライブ直下）に作る**。継承元から切り離せば直接権限だけが残り、それは削除できる。実際 AI合宿配下に作った機密フォルダはマイドライブ直下へ移動して初めて権限1件になった。
- **移動そのものは安全**。フォルダIDは移動しても不変なので、ID直書きの自動化は壊れない。旧ルール「移動は kim の UI ドラッグのみ」は廃止し、Claude が `update_file` の `parentId` で移動してよい（17フォルダで検証済み）。
- ただし **丸ごと動かす。中身をバラさない** — `親.getFoldersByName(名前)` で子を探す実装（ブース制作アプリの「案件」「備品カタログ」「_変換キャッシュ」）は、子だけ動かすと見つからず**同名フォルダを新規作成して二重化し、エラーも出ない**。
- 稼働中の自動化フォルダ（`claude-*-cmds`、weekly-bot 参照の `顧問ミーティング`、`秘書アプリ`、`ブース制作アプリ`）は技術的には移動可能だが**据え置き**（kim 判断・事故時の影響が整理の利得を上回る）。

関連: [[feedback_drive_default_folder]] [[feedback_no_drive_file_deletion]] [[feedback_execute_verify_before_done]] [[project_orgiast_drive_cleanup_202608]]

## 索引の要約
- 機密は作業ファイル_機密へ。継承権限は子で外せない
