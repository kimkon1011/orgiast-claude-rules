---
name: project-growi-manual-cli
description: Growi 社内マニュアルを Claude Code からページ単位で引く CLI（tools/growi-manual.mjs）。Drive の Part は 1 本 1.7MB で直読み不可、search→get の2手で引く
metadata: 
  node_type: memory
  type: project
  originSessionId: 9f364223-a627-47b3-b98f-99b46da3df15
  modified: 2026-08-30T10:19:35.128Z
---

2026-08-28 構築。Growi 社内マニュアル（orgiast-manual.com）を Claude Code の開発から実用的に参照するための経路。

## なぜ必要だったか
GAS「社内マニュアル-NotebookLM連携」が全文を Drive に Part01〜Part14 の Google Docs として吐いているが、
**1 Part = 約90万文字 / 1.7MB** で Drive MCP `download_file_content` がトークン上限を超える。
元々 NotebookLM 用に作られたもので、Claude Code からは事実上参照できなかった。

## ツール
`~/orgiast-claude-rules/tools/growi-manual.mjs`（PR #116, #117 で main 済み）。キャッシュは `~/.claude/cache/growi-manual/`。

| コマンド | 用途 |
|---|---|
| `sync` | 全 Part 取得＋索引作成→**publish-index を自動実行**。kim 環境のみ。約80秒。夜間バッチに配線済み |
| `publish-index` | 索引と meta を共通ハブ `1RLYbK6CKyPWRJsG6LY0WB9OzlbFYSFvw` へ発行（`growi-manual-index.tsv` / `growi-manual-meta.json`、in-place PATCH） |
| `install-index <索引> <meta>` | **鍵の無い他アカウントの入口。これだけで search が全ページに効く**。順序非依存、MCP保存JSON/生ファイル両対応 |
| `ingest <file>...` | 本文の取り寄せ。MCP 保存 JSON(base64)/生 txt から。**1本も取り込めなければ exit 1** |
| `search <kw> [--path P] [--body] [--limit N]` | タイトル・内部パスを検索し TSV。**本文は返さない**。本文ゼロでも動く |
| `get <id\|パス\|タイトル>` | 1ページの本文だけ。複数該当は exit 1。**未取得 Part は exit 3 で fileId と ingest 手順を案内** |
| `status` | Part数・ページ数・更新日時・`[本文あり]`/`[索引のみ]`。90日以上古いと STALE |

## 他アカウントの使い方（2026-08-30 確立・実データ検証済み）
**14本(各1.7MB)を落とす必要はない。** 索引2ファイルだけ入れれば全 6,867 ページの検索が成立する。
1. ハブを `search_files` して `growi-manual-index.tsv` / `growi-manual-meta.json` の fileId を取る（**ハードコード禁止**）
2. 各々 `download_file_content` → 索引は 1.5MB なので「大きいので保存した」と言われる（**それが正常**）
3. `install-index <索引の保存パス> <metaの保存パス>` → この時点で `search` が効く
4. `get` が exit 3 で止まったら、案内の fileId を落として `ingest` → その Part の全ページが引ける（通常1〜2本で足りる）

**実測 2026-08-28: 14 Parts / 6,867 ページ。1ページ約4KB に対し Part 全体 1.7MB（約390分の1）。**

## Drive 側
- フォルダ `1LMRI2jFpVG3WnDYlepgbOuyJ6ZBYzI8B`（owner: seisaku-team@orgiast.jp）
- GAS Script ID `1BVhALp3knyh4PaXGIre3v_ut6sOfWDMlAr_5S4yQM7-NGUzW-I5iLhIW`
- Part 数は増える。**14 決め打ち禁止**、`search_files` で実数を取る
- 各 Part テキストの構造: `### ページタイトル:` / `--- 内部パス: … ---` / `---------- マニュアル本文 ----------`、
  ページ区切りは `=== 次のページ ===` を含む行（`=` 連続だけで split すると本文内の記号で誤分割する）。CRLF + BOM

## 権限（2026-08-28 に変更）
- **元は `anyone: reader`（未認証の全世界公開）だった。** 未認証 curl で Part01 全文 1.7MB を取得できることを実証済み
- `domain: orgiast.jp / reader` を追加済み（`GOOGLE_IMPERSONATE=seisaku-team@orgiast.jp node scripts/drive-hub-sync.mjs share-domain <id> reader`）
- **2026-08-30 に `anyone` を削除済み**（NotebookLM は seisaku-team@orgiast.jp で使用と kim 確認）。
  `GOOGLE_IMPERSONATE=seisaku-team@orgiast.jp node scripts/drive-hub-sync.mjs unshare-anyone <id> --apply`
  （PR #129 で追加。既定 dry-run、`type:anyone` 以外は触らない、実行後 `after:` を必ず出す）
  - 検証: 未認証 curl が **HTTP 200 / 1,718,417 bytes → HTTP 401**。各 Part も継承で伝播。認証経路(sync)は無傷
- **`perms <id>` で見ると Drive MCP `get_file_permissions` より多く出る。** MCP は一部しか返さない
  （MCP では3件しか見えなかったが実際は8件）。権限を判断材料にするときは `perms` を使うこと
- 権限保持者に `masuda.orgiast@gmail.com`（社外ドメインの個人 Gmail）が writer で入っているが、
  **2026-08-30 kim 確認済みで問題なし。残すこと**（監査で再発見しても外さない）

## 付随
- 認証は `scripts/lib/drive-auth.mjs` に切り出し、`drive-hub-sync.mjs` と共用
- `GOOGLE_IMPERSONATE` で impersonate 先を上書き可（kim は writer なので読めるが、**権限の付与/削除は owner の
  seisaku-team でないと通らない**ため権限操作では必須）
- skill `growi-fetch` をこの手順に全面書き換え、Drive ハブへ push 済み（manifest version 3）

関連: [[feedback-growi-export-rule]] [[feedback-esm-main-guard-symlink]] [[project-claude-common-rules-drive-hub]]

## 索引の要約
- Partは1.7MBで直読み不可

## 2026-09-06: 同期を Growi 直取りへ移した（PR #283）
Drive の Parts を更新していたのは **VPS 上の夜間 cron で、2026-08-26 に停止**していた。
業者と連絡不能・サーバにも入れないため、**`sync-growi` で当社側（kim機の夜間バッチ）から直接 Growi を引く**形に置き換えた。

- 経路: セッションログイン → 全ページ列挙 → 変更分だけ本文取得 → Part生成(既存formatと同一) → Drive直書き(SA) → publish-index
- **API トークンは使えない**（[[feedback-growi-api-token-is-unusable]]）。**セッションのみ**。認証情報は `~/.claude/growi.env`
- 実測: **6,857ページ / 15 Parts / 126秒**。`totalCount 6902` との差 **45件は未解明**（毎回警告で表面化する）
- 旧版との path 差分は**全角スペースの正規化差**。旧 GAS 経路は `　` を半角に潰していた。新実装は原文を保持
- 列挙の罠は [[feedback-server-may-ignore-your-limit-param]]（limit を無視して常に20件返す）

**未了（次セッション）:**
1. **Drive への本番書き込みが未実施**（検証は `writeParts` 差し替えでスキップした）。実行すると 14 → 15 Parts になる
2. GAS の匿名 Web アプリ（`ANYONE_ANONYMOUS` = URL を知れば誰でもマニュアルを上書き可）の閉塞
3. 全アカウントへの告知（skill・索引配布は完了済み）
