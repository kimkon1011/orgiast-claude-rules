---
name: feedback-gas-command-queue
description: 全GASプロジェクトで Drive コマンドキューを必須化。初回1クリックで以後手作業0 (2026-06-11 絶対ルール化)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b9002e93-8c05-4dfc-80d2-b91d84496b79
---

## 絶対ルール (2026-06-11 確定)

**全 GAS プロジェクトで Drive コマンドキュー方式を必ず組み込む**。「事後で組み込む」「優先度低い」は禁止。プロジェクト立ち上げ時の最初の clasp push に含めること。

### なぜ必須か

- orgiast.jp の Workspace ポリシーで `clasp run-function` の広いスコープ認可がブロック
- Web App ANYONE_ANONYMOUS デプロイも (Workspace + Claude Code auto-mode classifier 両方で) 通らない
- 結果として「関数を実行する度にユーザーに ▶実行 を押してもらう」運用になり、本ルール 1.1 (徹底自動化) と矛盾
- コマンドキュー方式なら **初回 1 クリックで以後すべて 0 クリック**

### 過去事例

- 2026-05-25: オージャスト稼働状況シートで Claude が 10 回近く ▶実行 を要求 → ユーザーから「できるだけそちらで実行してもらえるかな」と要望 → このパターンを「標準」として導入
- 2026-06-11: 学会DB同期 GAS で「事後で組み込み可、優先度低」と Claude が提案 → ユーザーから「**こちら組み込んで、この Claude Code の全ルールに共通の絶対ルールにしてください**」と明示要望 → 標準パターンから **絶対ルール (省略禁止)** に格上げ
- 2026-06-11: 決算書リンク取込 GAS (決算書リンク取込（kim）/ scriptId `1_NlCRicJ0Zd_xC58rr9MBpQLv8rSYW0llLLJI6ewGn5M7oMS3JC4tRQ2`、master `1eTpKFyck2…` にバインド) で、Claude がキュー未組込のまま push → `importAndInspect` を2回 ▶要求 → さらに `clasp run-function` を試して "deploy as API executable" で失敗 → 事後でキューを retrofit し計**3クリック**させた。ユーザー「**そちらでできないのかな**」「**今後はすべてに適用されるルールに**」と再度明示。**反省: 最初の push にキューを含め、初回作業 (取込・書込み) を `setupOnce` に畳めば 1 クリックで済んだ。retrofit は禁止。** cmd folder `1grKtdl1DFcrQZLm766rgV079_IzLjav7`

## 実装テンプレ

### A. プロジェクト立ち上げ時に組み込む 4 要素

1. **`Setup.gs` に `setupOnce()` を 1 つだけ用意**
   - kim が ▶ 実行するのはこれだけ
   - 中身: プロジェクト固有のセットアップ (シート列追加など) + `installCommandQueue()` を必ず呼ぶ
   - 「2 つ関数を選んで実行してね」型は禁止 (1 click で済むよう統合)

2. **`_COMMANDS_()` ホワイトリスト**
   - 関数名 → 関数オブジェクトの map を返すヘルパー
   - **動的呼び出し (`eval`, `this[name]()`) は禁止**、明示登録のみ
   - 例: `bootstrap, syncAll, syncOne, installTriggers, pingDb, inspectColumns` 等

3. **`installCommandQueue()` / `processCommandQueue()`**
   - `installCommandQueue`: `DriveApp.createFolder('claude-<project>-cmds')` → folder ID を `CMD_FOLDER_ID` Script Property に保存 → 1分トリガーを設置
   - `processCommandQueue`: 1分ごと発火、`cmd_*.json` を読みホワイトリストの関数だけ実行、結果を `result_<id>.txt` で書き戻し、`cmd_*.json` は `setTrashed(true)`

4. **`appsscript.json` の `oauthScopes`**
   - 最低限: `spreadsheets`, `drive`, `script.scriptapp`
   - 外部 API を叩くなら `script.external_request` も

### B. kim 側の手作業 (1 回だけ)

- [GAS エディタ](https://script.google.com/a/orgiast.jp/d/<SCRIPT_ID>/edit) を開く
- 関数選択で **`setupOnce`** → ▶ 実行 → OAuth 承認

これで:
- 必要スコープ (Sheets / Drive / URL Fetch) が承認される
- Drive フォルダが作られる
- 1 分トリガーが起動する

### C. Claude 側の運用 (2 回目以降)

- `mcp__claude_ai_Google_Drive__create_file` で `cmd_<unique>.json` を投げる
  - `parentId`: `CMD_FOLDER_ID` (Script Property から取得 or 初回ログから把握)
  - `mimeType`: `text/plain` + `disableConversionToGoogleType: true`
  - body: `{"command": "syncAll", "args": []}`
- 1 分以内に `processCommandQueue` が拾って実行
- `read_file_content` で `result_<unique>.txt` を読み返す

### D. ファイル形式

```json
// cmd_<unique>.json
{"command": "bootstrap", "args": ["bakrqgpkhtxkonxkutwy", "sbp_xxxx..."]}

// result_<unique>.txt
{"ok": true, "command": "bootstrap", "result": {...}, "ts": "2026-06-11T..."}
```

## セキュリティ

- **ホワイトリスト方式**: `_COMMANDS_()` に登録された関数しか呼べない。任意コード実行不可
- フォルダはオーナーだけが書き込み権限、公開しない
- 機密データ (API キー等) はコマンドに含めず、**Script Properties から読む**
- 1 分より短いトリガー間隔は使わない (Apps Script の trigger quota を消費)

## やってはいけない

- ホワイトリストにない関数を `eval` / `this[name]()` で呼ぶ
- フォルダを「リンクを知っている全員」共有にする
- 「とりあえず ▶ クリック頼みます」を 2 回以上繰り返す (1 回で済まないなら設計が間違っている)
- `setupOnce` を分割して「先に setupColumns、次に installCommandQueue」のように 2 click にする
- **`installTriggers` 系で `ScriptApp.getProjectTriggers().forEach(deleteTrigger)` を無条件にやる** ← processCommandQueue トリガーを巻き添え削除してキューを壊す
  - 必ず handlerFunction 名でフィルタする: `if (t.getHandlerFunction() === 'syncAll') ScriptApp.deleteTrigger(t);`
  - 過去事例 (2026-06-11): 学会DB同期 GAS で installTriggers が全トリガーを削除 → cmd queue 死亡 → 復旧のため user に追加 1 click を要求した。1 click ルールを守れず

## 関連

[[feedback-gas-clasp-unified]] [[feedback-automate-everything-possible]] [[feedback-google-workspace-url-format]] [[feedback-action-url-always]] [[feedback-max-automation-minimum-handoff]]

詳細は ONBOARDING.md §1.4.1 参照。
