---
name: feedback-drive-place-existing-file-server-side-copy
description: 既にDrive上にあるファイルを別フォルダへ「配置」するのはアップロード不要。files.copy のサーバサイドコピーで済み、バイナリはローカルを一切通らない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: cf4a8d71-fc18-4275-8089-fa7685b034fd
  modified: 2026-09-12T18:05:10.040Z
---

**「Drive MCP がバイナリ非対応だから zip を上げてもらう／投稿ツールを作る」と考える前に、そのファイルが既に Drive 上に無いかを検索する。**
既存ファイルの「配置（別フォルダへ入れる）」は `files/{id}/copy` + `parents` の**サーバサイドコピー**で完結する。バイナリはローカルに落ちない・アップロードも要らない＝**user の手作業ゼロ**。

```
POST https://www.googleapis.com/drive/v3/files/{SRC}/copy?fields=id,name,md5Checksum,size,parents&supportsAllDrives=true
Content-Type: application/json
{ "name": "<同名>", "parents": ["<配置先フォルダID>"] }
```
- 認証は `tools/lib/drive-auth.mjs` の `getDriveToken()`（DWD・`GOOGLE_IMPERSONATE` 既定 kim@orgiast.jp）。
- `addParents`/`removeParents`（files.update）は**移動**＝元フォルダから消える。配置なら **copy** を使う。
- 実行前に `'<DEST>' in parents and name = '<name>' and trashed = false` で**冪等ガード**、実行後に同じクエリで **read-back 検証**（md5 と size が元と一致することまで見る）。

**Why（2026-09-13 実測）**: next-session TODO「Reブース廃棄ゼロマークのロゴ一式を Drive『認証ロゴ』へ配置（Drive MCP がバイナリ非対応。kim が zip を上げるか投稿ツールを作る）」は**前提が誤り**だった。
`廃棄物ゼロ!!.png` は既に Drive 上に**同一バイトで2箇所**（`制作/制作物最終版` と `Copy of 制作/制作物最終版`、md5 `64e50783…` / 2471×1407 / 1,076,073B）存在した。
`files.copy` 1回で `【ロゴ】Reブース/認証ロゴ` (`1-DrH3g3mTeboSpTWn8TrHjsbj25zl20u`) へ配置完了（新 id `1aKZigLCuEtbIFBBNt7roWm5onreMghmU`・md5 一致を read-back 確認）。**ツール作成も kim の zip アップも不要だった。**
→ 教訓: 「バイナリだから無理」の前に **`name contains` / `fullText contains` で Drive を検索**する。無いと決めつけて user に手作業を振るのが一番高くつく。

関連: [[feedback-drive-mcp-permissions-incomplete]] [[feedback-sa-drive-dwd-pattern]] [[feedback-minimize-user-work-absolute]]
