---
name: reference-rebooth-wp-admin-route
description: rebooth.co.jp（WordPress）の投稿を Claude が直接編集する経路。REST は Basic認証で401、wp-login.php のCookieログイン＋edit.php一括編集で可
metadata:
  node_type: memory
  type: reference
  originSessionId: c928fc5c-86df-4fc8-bfe0-c331259ce169
  modified: 2026-10-29T07:40:26.223Z
---

rebooth.co.jp は WordPress（heteml、PHP 8.3）。実績は投稿タイプ `works`（URL `/works/<ID>/`）。

- `/wp-json/` は Basic認証（realm "Access denied"）で 401 → REST API は使えない
- `/wp-login.php` と `/wp-admin/` は認証なしで到達可。管理者ユーザー `orgiast` の資格情報は、サーバー台帳シート（FTP/WP 一覧、行16「rebooth」）にある。過去ログ b88a859f の Drive 読み取り結果で確認
- 実績の公開・非公開切替は、Cookie ログイン →`/wp-admin/edit.php?post_type=works` の `_wpnonce`（bulk-posts）を取得 → POST `edit.php` に `action=edit&bulk_edit=1&_status=private&post[]=<ID>` で実行。一括編集は指定した項目だけ変わり、タクソノミーは変わらない
- 投稿の特定は `edit.php?post_type=works&s=<社名>`（`p=<ID>` では行が出ない）
- 2026-10-29 実績 884（オーガニックビューティー 健康博覧会）・63（三菱総研DCS 2025）を非公開化。公開側 404、/works/ 一覧・サイトマップから消えたことを確認

関連: [[project-rebooth-site]]
