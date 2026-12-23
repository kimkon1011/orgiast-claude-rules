---
name: feedback-gas-claude-execution
description: GAS 関数の実行は Claude 側で完結させる。手動実行依頼は最小化
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e15415c2-f1d3-440f-9619-1cfa49a2a957
---

GAS 関数の実行は **可能な限り Claude 側で完結**させる。「スクリプトエディタを開いて関数を選んで実行してください」という依頼は、初回 OAuth と Apps Script API トグル以外では避ける。

**Why:** user は本業の経営判断に集中したい。スクリプトエディタを開いて関数を選ぶ往復が積み重なるとプロジェクトの体感速度が落ちる。Claude 側の `clasp run` で実行できれば、その分すべて user の手間が消える。

**How to apply:**

1. **新規 GAS プロジェクトを作るとき**:
   - `clasp create-script` で作成直後、Apps Script API トグルが必要であることを **user に1回だけ依頼**: https://script.google.com/a/orgiast.jp/home/usersettings → 「Google Apps Script API」をオン
   - これは OAuth 設定と同等のユーザー側必須作業（[[feedback-automate-everything-possible]] の例外）
   - 設定後は `clasp create-deployment` でデプロイ作成 → `clasp run <fn>` で実行できる

2. **既存 GAS プロジェクトを触るとき**:
   - 既に API トグル済みかは `clasp run anyFunction` で試して `Script function not found. Please make sure script is deployed as API executable.` が出るか確認
   - 出たら user に API トグル依頼（その1回だけ）

3. **代替経路（user が API トグルを拒否したとき）**:
   - Web アプリデプロイ（`doGet`/`doPost` dispatcher + secret token を URL に含める）で WebFetch から実行
   - ただし ANYONE_ANONYMOUS デプロイは秘匿性に注意

4. **手動実行を user に依頼してよい例外**:
   - 初回 OAuth 同意（スコープ追加時の権限承認は user じゃないと押せない）
   - Apps Script API トグル（上記の一度きり）
   - GAS のサイドバー UI 操作テスト（user が画面で見るのが目的）

5. **コード push 後の検証は `clasp run` で取得したログを Claude 側で読む**。Logger.log 出力は clasp run の応答に含まれる。

関連: [[feedback-automate-everything-possible]] [[feedback-gas-clasp-unified]] [[feedback-action-url-always]]
