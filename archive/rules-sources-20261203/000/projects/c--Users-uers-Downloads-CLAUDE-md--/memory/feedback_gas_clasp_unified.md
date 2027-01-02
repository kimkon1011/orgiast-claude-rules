---
name: feedback-gas-clasp-unified
description: GAS開発フローは clasp 統一。手作業のコピペ貼り付けは廃止し、ローカル修正 → clasp push -f で反映する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: a96828bd-7458-47e3-b3ce-60da465369da
---

すべての Google Apps Script プロジェクトの開発フローを `@google/clasp` に統一する。**修正 → 反映 → Web App 再デプロイまで Claude 側で完結させ、ユーザーには手順案内しない**。

**Why:**
- 2026-05-22 トライアル合格審査アプリで「ローカル修正 → VSCodeで全選択コピー → GASエディタで全選択ペースト」を修正のたびにユーザーが手作業で繰り返すのが負担だった。
- 2026-05-25 学会協賛ナビの事務局 Receiver GAS の Discord 通知を修正する際、最初にユーザーへ「Apps Script エディタで保存→再デプロイしてください」と手順案内したところ、ユーザーから「それができるなら、最初からそちらでやるようにしてください。これは徹底ルールで」と明確な指示。**bound script でも scriptId 発見→clasp push→clasp deploy --deploymentId で URL を維持したまま再デプロイ可能** であることが判明し、これを今後の徹底ルールとする。

**How to apply:**

- **GAS に触る作業（新規・既存問わず）に入った瞬間に clasp 化する**。「ユーザーにペーストしてもらう」「Apps Script エディタで保存してもらう」「手動で再デプロイしてもらう」のいずれも **案内禁止**。代替手段を尽くす:
  - scriptId を知らない場合の **既存 bound script の発見順序**:
    1. `sync-gas` 等のプロジェクトディレクトリに `.clasp.json` 既存ならそれを使う
    2. `clasp list --noShorten | grep <キーワード>` で標準スクリプトを検索（bound script は出ないことが多い）
    3. Drive MCP で `mimeType = 'application/vnd.google-apps.script' and modifiedTime > '<関連スプレッドシート作成直後>' and owner = 'me'` でスプレッドシート作成直後に作られた **「無題のプロジェクト」** を探す（bound script はこの名前で残っていることが多い）
    4. clasp pull -f で内容を取得し関数名や文言で目的のスクリプトか同定
  - **Web App のデプロイは必ず既存 deploymentId を再利用**: `clasp deploy --deploymentId <既存ID> --description "..."`。新規 deploy を作ると URL が変わって Next.js 側の `GAS_RECEIVER_URL` env を更新する必要が出るため避ける。既存 ID は `clasp deployments` で確認
- **新規 GAS プロジェクトは Claude が `clasp create` で作る**:
  - スプレッドシートバインド型: `clasp create --type sheets --title "<プロジェクト名>" --rootDir .`（コンテナとして新しいスプレッドシートも同時に作られ、`.clasp.json` も自動生成、scriptId を聞かなくて済む）
  - スタンドアロン型: `clasp create --type standalone --title "<プロジェクト名>" --rootDir .`
  - Doc/Form バインドが必要なら `--type docs` / `--type forms`
  - Web App として公開する場合は `clasp create --type webapp ...`
  - 既存スプレッドシートに紐付けたい場合のみ、ユーザーから scriptId をもらって `.clasp.json` を手書きする（例: 2026-05-22 のトライアル合格審査アプリで発生したパターン。`clasp list` で見つからなかったのは Apps Script API が未有効だったため／プロジェクト名が「無題のプロジェクト」のままだったため。**Apps Script API は事前に必ず有効化**: https://script.google.com/home/usersettings ）
- 既存の GAS プロジェクト（[[project-orgiast-100oku]] の Code.gs、[[project-kobaibu-app]] のメンバー同期、[[project-origuchi-payment-auto-update]] の支払い管理 GAS、`orgiast-assistant-cleanup`、`社内マニュアル-NotebookLM連携` など）も**修正の機会が来たタイミングで順次 clasp 化**する（一気に全部やるのではなく、触る時に統一する）
- ユーザー側の初回環境構築は 1 回だけ: `npm install -g @google/clasp` / `clasp login`（kim@orgiast.jp）/ https://script.google.com/home/usersettings で Apps Script API を ON
- ファイル構成は `appsscript.json` + `*.gs` + `*.html` をディレクトリ直下に置く（rootDir="."）
- 修正後は **「コピペしてください」と案内しない**。`clasp push -f` を実行して反映完了を報告する
- Web App の場合は **必ず再デプロイまで Claude が実行**: `clasp deploy --deploymentId <既存>` で URL 維持しつつ最新コードに切替
- ユーザーがプロジェクトを開いている時はキャッシュクリア＆サイドバー再オープンが必要、と最後に伝える

## clasp create は既存の appsscript.json を既定値で上書きする（2026-08-19 実測）

先に `appsscript.json`（oauthScopes / executionApi / webapp を書いたもの）を用意してから
`clasp create --rootDir .` を実行すると、**clasp が既定の内容で丸ごと上書きする**
（`timeZone: America/New_York` / scopes 無し / webapp 設定無しになる）。
出力に `Cloned one file.. └─ appsscript.json` と1行出るだけなので気付きにくい。
未追跡ファイルだと git からも戻せない。

**How to apply:** `clasp create` は**先に**実行し、そのあとで `appsscript.json` を書いて
`clasp push -f` する。逆順にするなら create 前にコピーを退避しておく。
push 後は `timeZone` が `Asia/Tokyo` か、`oauthScopes` と `webapp` が残っているかを必ず読み返す。
Web App のデプロイ更新は `clasp deploy --deploymentId <既存ID>` で行い URL を変えない。

## 索引の要約
- LockService/trigger cache

**関連**: [[feedback_gas_cmdqueue_concurrent_safe]] — コマンドキューは LockService + 即時 trash の二重防御
