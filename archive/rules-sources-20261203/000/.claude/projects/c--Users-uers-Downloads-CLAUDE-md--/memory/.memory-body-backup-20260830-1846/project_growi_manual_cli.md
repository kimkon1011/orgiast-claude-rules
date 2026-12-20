---
name: project-growi-manual-cli
description: Growi 社内マニュアルを Claude Code からページ単位で引く CLI（tools/growi-manual.mjs）。Drive の Part は 1 本 1.7MB で直読み不可、search→get の2手で引く
metadata: 
  node_type: memory
  type: project
  originSessionId: 9f364223-a627-47b3-b98f-99b46da3df15
  modified: 2026-08-30T00:01:33.551Z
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
| `sync` | Drive API で全 Part 取得＋索引作成。**kim 環境のみ**（SA 鍵が要る）。実測 約80秒 |
| `ingest <file>...` | **SA 鍵の無い他アカウント用**。Drive MCP が保存した JSON(base64)/生 txt から取り込む |
| `search <kw> [--path P] [--body] [--limit N]` | タイトル・内部パスを検索し TSV。**本文は返さない** |
| `get <id\|パス\|タイトル>` | 1ページの本文だけ。byteStart/byteEnd で部分読み。複数該当は exit 1 |
| `status` | Part数・ページ数・更新日時。90日以上古いと STALE |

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
- 権限保持者に **`masuda.orgiast@gmail.com`（社外ドメインの個人 Gmail）が writer** で入っている（未対応・要判断）

## 付随
- 認証は `scripts/lib/drive-auth.mjs` に切り出し、`drive-hub-sync.mjs` と共用
- `GOOGLE_IMPERSONATE` で impersonate 先を上書き可（kim は writer なので読めるが、**権限の付与/削除は owner の
  seisaku-team でないと通らない**ため権限操作では必須）
- skill `growi-fetch` をこの手順に全面書き換え、Drive ハブへ push 済み（manifest version 3）

関連: [[feedback-growi-export-rule]] [[feedback-esm-main-guard-symlink]] [[project-claude-common-rules-drive-hub]]
