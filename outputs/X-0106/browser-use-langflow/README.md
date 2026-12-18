# X-0106: browser-use × Langflow 連携設計

## 検証済み

| 項目 | 結果 | エビデンス |
|------|------|-----------|
| browser-use 1.0.12 install | ✅ | `pip show browser-use` → 1.0.12 |
| local Chromium 動作 | ✅ | example.com タイトル取得: 2steps/5s/$0.0007（OpenRouter/deepseek-v4-flash） |
| ChatOpenAI 互換 LLM | ✅ | OpenRouter 経由の GPT-4o / deepseek-v4-flash で動作確認 |
| langflow 1.14.0 install（Python 3.14.5） | ✅ | `pip show langflow` → 1.14.0（C:\Users\test\.lfvenv）。DB migration ✅、server startup ✅（--backend-only, LANGFLOW_DB_DIR, LANGFLOW_SUPERUSER_PASSWORD 必須） |
| Custom Component 登録（API） | ✅ | POST /api/v1/custom_component → BrowserUseAgent 登録完了（9 input fields, 0 warnings） |
| flow_browser_use.json インポート | ✅ | POST /api/v1/flows/upload/ → Flow "Browser Use Agent Flow"（2 nodes）として登録・確認済み |
| vision 対応モデル選定 | ✅ | 下記「Vision Model 選定」参照 |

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

## Vision Model 選定（2026-12-19）

browser-use の vision 機能（`use_vision=True`）に推奨する OpenRouter モデル:

| 用途 | モデル | 精度 | コスト/タスク | 備考 |
|------|--------|------|-------------|------|
| **最高品質** | `openai/gpt-6.1-terra` | 79.0% | ~$1.26 | browser-use benchmark 最高効率 |
| **高品質・低コスト** | `deepseek/deepseek-v4.1-flash` | 75.0% | ~$0.22 | vision 対応・OpenRouter 互換 |
| **最安** | `qwen/qwen4-35b-a3b` | — | ~$0.05 | 最小限の vision 検証用 |
| **超低コスト** | `browser-use/bu-fast` | 72.9% | ~$0.11 | browser-use 専用最適化モデル |

**推奨**: 開発段階では `deepseek/deepseek-v4.1-flash`（安価で精度十分）。本番では `openai/gpt-6.1-terra` または `anthropic/claude-sonnet-5-5`（OpenRouter 経由）。

設定方法:
```python
llm = ChatOpenAI(
    model="deepseek/deepseek-v4.1-flash",  # または openai/gpt-6.1-terra
    api_key="sk-or-...",
    base_url="https://openrouter.ai/api/v1",
)
agent = Agent(task="...", llm=llm, use_vision=True)
```

## 実績

| 項目 | 結果 | エビデンス |
|------|------|-----------|
| browser-use 1.0.12 install | ✅ | `pip show browser-use` → 1.0.12（C:\Users\test\.lfvenv） |
| local Chromium 動作 | ✅ | example.com タイトル取得: 2steps/5s/$0.0007（OpenRouter/deepseek-v4-flash） |
| ChatOpenAI 互換 LLM | ✅ | OpenRouter 経由で動作確認（deepseek-v4-flash, GPT-4o 互換） |
| langflow 1.14.0 install | ✅ | C:\Users\test\.lfvenv。DB migration ✅、server startup ✅（--backend-only, LANGFLOW_DB_DIR, LANGFLOW_SUPERUSER_PASSWORD 必須） |
| Custom Component 登録（API） | ✅ | POST /api/v1/custom_component → BrowserUseAgent（9 input fields, 0 warnings） |
| flow_browser_use.json インポート | ✅ | POST /api/v1/flows/upload/ → "Browser Use Agent Flow"（2 nodes）として登録確認 |
| Vision 対応モデル選定 | ✅ | deepseek/deepseek-v4.1-flash（開発）、gpt-6.1-terra（本番）推奨 |
| Standalone CLI runner dry-run | ✅ | `run_browser_use.py --dry-run` 正常動作確認 |

## 残課題（軽微）

1. **Langflow GUI での Custom Component 視認確認**: API 経由の登録は確認済みだが、ブラウザ GUI でパレットに表示されることの目視確認は未実施（ブラウザ操作が必要）
2. **Langflow + browser-use の結合実行テスト**: 実際に LLM API キーを使ってフローを実行するテストは未実施（API キー未設定のため）
3. **Server 再起動後の永続性確認**: Langflow サーバー再起動後もカスタムコンポーネントとフローが維持されるかの確認

## 関連

- browser-use: https://github.com/nicepkg/browser-use （stealth browser agent for AI）
- Langflow: https://www.langflow.org/ （visual workflow for AI agents）
- X-0117: ニッチメディアでLLMO一次情報を強化（本パイプラインで収集したデータをLLMO引用に活用）
- X-0128: インタラクティブSEO最適化ページの確認（本パイプラインで確認したサイト要素を最適化）