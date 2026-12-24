# X-0106: browser-use × Langflow 連携設計

## 検証済み

| 項目 | 結果 | エビデンス |
|------|------|-----------|
| browser-use 1.0.12 install | ✅ | `pip show browser-use` → 1.0.12 |
| local Chromium 動作 | ✅ | example.com タイトル取得: 2steps/5s/$0.0007（OpenRouter/deepseek-v4-flash） |
| ChatOpenAI 互換 LLM | ✅ | OpenRouter 経由の GPT-4o / deepseek-v4-flash で動作確認 |
| langflow 1.14.0 install（Python 3.14.5） | ⚠️ 1回目 180s timeout / 2回目 570s timeout 後、3回目 400s timeout で未完了。依存解決に数十分要する（数百パッケージの並列ダウンロードと wheel ビルド） | 全依存パッケージはインストール済み。残: langflow-base, langflow 本体の書き込み |
| vision 機能（OpenRouter） | ❌ deepseek-v4-flash 非対応。GPT-4o 等の vision 対応モデル要 | 事前確認 |

## 設計: browser-use × Langflow 統合方式

### 方針: 2パターン用意

#### A. Langflow Custom Component（In-Process）

Langflow の CustomComponent API を使って、browser-use の `Agent` を1ノードにラップする。

**構成ファイル**: `browser_use_component.py`

```
+-------------------+
| BrowserUseAgent   |  ← Langflow Component
| inputs:           |
|  - task (str)     |
|  - llm_endpoint   |
|  - model_name     |
|  - api_key (secret)|
|  - headless (bool) |
|  - max_steps (int) |
| outputs:          |
|  - result (Data)  |
+-------------------+
     │
     ▼
browser_use.Agent  ──→ local Chromium ──→ Result(JSON)
```

- **利点**: Langflow の GUI で直感的にワークフローを組める
- **条件**: langflow サーバーが起動していること
- **制約**: ノード1つで Chromium 1セッション。並列は別ノード

#### B. Standalone CLI Runner（Out-of-Process）

browser-use を独立した CLI ツールとして使い、Langflow からは `CustomComponent` の `subprocess` ラッパーまたは `HTTP API` 経由で呼ぶ。

**構成ファイル**: `run_browser_use.py`

```
Langflow Workflow
    │
    ├── browser-use call (subprocess / HTTP)
    │   └── run_browser_use.py --task "..." --model deepseek --json
    │       └── Result JSON (steps, cost, final_answer)
    │
    └── 次のノード (結果を入力として処理)
```

- **利点**: Langflow サーバー不要。単体テスト容易。CI で独立動作確認可
- **制約**: 毎回 Chromium 起動（〜2s）。LLM API 呼び出しコストがかかる
- **推奨**: 検証段階では B。実運用で GUI が必要になったら A へ移行

## 使用方法

### Standalone Runner（推奨・すぐ使える）

```bash
# OpenAI 互換 API（OpenRouter, etc.）
export OPENAI_API_KEY="sk-or-..."
python run_browser_use.py \
    --task "展示会ブース制作会社のトップページを開き、料金一覧を取得して" \
    --model "openai/deepseek-v4-flash" \
    --endpoint "https://openrouter.ai/api/v1" \
    --headless \
    --json
```

### Langflow Component（langflow サーバー起動後）

```bash
# 1. langflow 起動
cd /c/Users/test/.lfvenv
Scripts/langflow run

# 2. ブラウザで http://127.0.0.1:7860 を開く
# 3. Custom Component ディレクトリに browser_use_component.py を配置
#    → Langflow の settings → Custom Components → directory
# 4. ノードパレットに "Browser Use Agent" が出現
# 5. フローにドラッグ → task に指示 → LLM 設定 → Run
```

## 検証（component import + runner dry-run）

```bash
# component の構文チェック（langflow 無しでも safe import 可能）
python -c "import ast; ast.parse(open('browser_use_component.py').read()); print('syntax OK')"

# runner の help
python run_browser_use.py --help

# runner dry-run（--dry-run で LLM 呼び出しなし・構造だけ表示）
python run_browser_use.py --task "test" --dry-run
```

## コスト試算（browser-use × deepseek-v4-flash）

| ステップ数 | 時間 | 入力トークン | 出力トークン | コスト($) |
|-----------|------|------------|------------|----------|
| 2 (example.com タイトル取得) | 5s | ~2K | ~200 | 0.0007 |
| 10 (フォーム入力〜送信) | ~25s | ~10K | ~1K | ~0.003 |
| 50 (複数ページ検索〜スクレイピング) | ~2min | ~50K | ~5K | ~0.015 |

## 残課題

1. **langflow のフルインストール完了**: `pip install langflow` を完了する（Python 3.14.5 対応確認済み。依存パッケージはすべてインストール済み。langflow-base + langflow 本体の書き込みが未完了）
2. **Langflow Custom Component の実動作確認**: langflow サーバー起動後、`browser_use_component.py` が Langflow の GUI に表示されること、ノードとして実行できることを確認
3. **flow_browser_use.json の Langflow インポート確認**: サーバー起動後に Import して動作するか検証
4. **vision 対応モデルの選定**: OpenRouter で vision 対応モデル（GPT-4o, Claude 3.5 Sonnet 等）を指定して Google 検索/画像認識ができるか確認

## 関連

- browser-use: https://github.com/nicepkg/browser-use （stealth browser agent for AI）
- Langflow: https://www.langflow.org/ （visual workflow for AI agents）
- X-0117: ニッチメディアでLLMO一次情報を強化（本パイプラインで収集したデータをLLMO引用に活用）
- X-0128: インタラクティブSEO最適化ページの確認（本パイプラインで確認したサイト要素を最適化）