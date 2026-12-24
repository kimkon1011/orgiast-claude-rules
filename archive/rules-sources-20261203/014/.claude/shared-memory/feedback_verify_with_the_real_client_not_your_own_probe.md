---
name: feedback-verify-with-the-real-client-not-your-own-probe
description: 自分で書いた probe で 200 を確認しても、実クライアントが別メソッド/別経路で叩いていれば配信は0件。検証は必ず本番の実クライアントコードを実HOMEに近い環境で走らせて「受け取った件数」で判定する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 97b3001a-4c45-4bb5-be88-b592465f1976
  modified: 2026-09-03T07:59:22.413Z
---

**「エンドポイントが200を返した」は検証ではない。実クライアントを走らせて"受け取れた件数"を見るまで、何も届いていない可能性がある。**

2026-09-03 実測（keyserve `/api/memory` / memory 258件の全PC配信）。
前セッションは「本番デプロイ後に `/api/memory` を叩いて 200 / files 258件」を完了条件にしていた。
実際に叩くと**確かに 200 だった**。しかし実クライアント `tools/memory-share.mjs` を
受信側PCを模した HOME で走らせると `memory-share install 取得失敗: HTTP 405` で**配置0件**だった。

原因は2つとも「200 を見ただけでは絶対に見えない」層にあった:

1. **メソッド不一致** — probe は POST で叩いていたが、クライアントは `fetch(url, {headers})`＝**GET**。
   サーバは `POST` 以外を 405 にしていた。デプロイ済み・認証OK・200 を確認済みでも**全PCに1件も届かない**。
2. **届いても索引に載らない** — `installSharedMemories` は `shared/` に258件置きながら、
   `MEMORY.md` に `## ドメイン索引` も既存の共有知見行も無い場合**1バイトも書かずに `indexed: 258` を返す**。
   MEMORY.md はセッション開始時に読まれる索引なので、載らない memory はそのPCから永久に見えない。
   **ログが「258件 indexed」と嘘をつく**のでログ監視でも気付けない。

**Why:** 自分で書いた probe は「自分の想定」を検証しているだけで、クライアントの想定とはズレる。
配信系はサーバが正常でも受け側の1行で全損する。しかも成功カウントを返すので無音で壊れる。

**How to apply:**
- 完了条件を「エンドポイントが200」ではなく **「実クライアントを走らせて N 件受け取れた」** に書く。
  実クライアントの export（`installSharedMemories` 等）を**そのまま import** し、
  `home` を差し替えた使い捨て HOME に対して実HTTPで走らせる（モックにしない）。
- 受信側の「反映先」まで見る。ファイルが置かれただけでなく、**索引/設定/UI からそれが参照されているか**を実測する。
- 成功カウントを返す関数は、返り値と**ディスクの実態**を別に確認する。
  遠隔PCの状況照会には、ログの最終行ではなく実態（`shared/*.md` の件数・MEMORY.md の参照有無）を返させる。
- サーバ側で直せるなら**サーバを両対応にする**（GET/POST 両許可）。クライアント修正は全PCの自己更新待ちで最大1日かかる。

関連: [[feedback_vercel_serves_repo_root_files]] [[project_orgiast_keyserve]]
[[feedback_distributed_tooling_silent_noop]] [[feedback_test_under_real_runtime_conditions]]
