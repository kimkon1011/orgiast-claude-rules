---
name: feedback_gas_scope_addition_suppresses_onopen
description: GASでカスタムメニューが消えたら①Nodeテストファイル混入②スコープ追加を疑う
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

コンテナバインド GAS で **カスタムメニューが丸ごと消える / onOpen が走らない** 症状の主因は2つ。両方 clasp push が引き金。

**① Node/テストファイルの混入 (最頻・2026-07-07 実際の真因)**
- `test/*.test.js` 等が clasp push でサーバに乗ると、**トップレベルの `Buffer.alloc()` / `require()` / `process.exit()` が GAS ロード時に ReferenceError**(GASにBuffer等は無い) → **プロジェクト全体が初期化失敗 → onOpen 登録されず全メニュー消滅**。
- GAS は全 .gs/.js を単一グローバルスコープでロードし、どれか1ファイルのトップレベルが throw すると全滅。
- **対策: 必ず `.claspignore` で `test/**` `**/*.test.js` `node_modules/**` `*.md` を除外。** clasp push は同期なので、除外後に微修正して再push すればサーバからも消える(「Script is already up to date」で止まる時は Code.js にコメント1行足して強制同期)。

**② oauthScope 追加による simple トリガー抑制**
- appsscript.json に新スコープ(例 `script.scriptapp`)を足すと再認可が済むまで simple onOpen/onEdit が停止。バインドは追加スコープを避ける設計に(installable トリガーを使わず、simple onEdit=同一SS内のみ+別の認可済みスクリプトのポーラーで特権処理を代行)。

**診断順序:** メニュー消えた → まず clasp push のファイル一覧に test/Node ファイルが無いか(①) → 次に直近のスコープ変更(②) → 元に戻して再push → リロード。

関連: [[project_booth_master_integration]] の I列タスク実行ボタン。
