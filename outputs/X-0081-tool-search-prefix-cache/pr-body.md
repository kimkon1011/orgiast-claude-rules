# AIニュース提案 X-0081: Tool Searchと固定プレフィックスでキャッシュ最適化

## 変更

- MiniMax Code技術報告のTool Search、window freeze、8 harness比較を一次資料で再検証
- ブース見積・図面・部材リストtoolを固定順で常設するmanifestを追加
- deferred tool検索、compaction区間内のbyte一致、案件中MCP追加禁止を共通gate化
- 正常系・1byte差・必須tool欠落・重複・検索・未登録toolのテストを追加

## 検証

- `node --test tools/*.test.mjs`
- `node tools/tool-search-prefix-cache-gate.mjs --check config/booth-tool-prefix.json`

## 安全

新規Claude API、SDK、モデル指定、自動fallback、外部送信、workflow変更はありません。
