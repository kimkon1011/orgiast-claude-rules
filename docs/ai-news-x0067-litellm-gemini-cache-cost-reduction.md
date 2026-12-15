# AIニュース提案 X-0067: LiteLLM × Gemini コンテキストキャッシュでAI APIコスト88%削減

## 問題

Claude Code から Gemini API を LiteLLM 経由で利用する際、プロンプトの固定部分（システム指示・ツール定義・業務ルール）が毎回再送され、**キャッシュが効いているように見えてコストが削減できていなかった**。LiteLLM のログに `cache_hit=False` と表示されるため「キャッシュが機能していない」と誤診しやすい。

## 解決策: LiteLLM プロキシ + Gemini 暗黙的キャッシュ

### アーキテクチャ

```
Claude Code → LiteLLM（プロキシ/変換） → Gemini API（gemini-3-flash-preview）
```

### 効果測定（実測値）

| 指標 | 値 |
|------|------|
| 入力トークン全体 | 33,097 |
| キャッシュヒット | 32,441（**98%**） |
| 新規入力 | 656 |
| コスト削減率 | **約88%**（$0.0165 → $0.00195） |

### LiteLLM 設定のポイント

1. **`temperature: 0.0`** — キャッシュヒット率を安定させるため固定
2. **`safety_settings` → `BLOCK_NONE`** — コード実行時の誤ブロック防止
3. **`drop_params: true`** — Anthropic 固有パラメータを適切に処理

### Gemini 暗黙的キャッシュの仕様

- **条件**: 2,048 トークン以上でプロンプト前方一致
- **割引**: キャッシュヒット時は入力トークン料金が **10分の1（90%オフ）**
- **保持**: ベストエフォートで最大24時間（メモリ上）

### 参考: 料金比較

| モデル | 通常入力 | キャッシュ読取 | キャッシュ有効期限 |
|--------|---------|--------------|------------------|
| Gemini 3 Flash-preview | $0.50/1M | $0.05/1M | 暗黙的: 自動 / 明示的: 1時間〜 |
| Claude Sonnet 4.6 | $3.00/1M | $0.30/1M | 設定により柔軟 |

### 注意点

- **LiteLLM の `cache_hit` ログは内部キャッシュであり、Gemini 側のキャッシュとは無関係**。確認は Google AI Studio のダッシュボードが正解。
- 明示的キャッシュ（`cache_control_injection_points`）に切り替えるとストレージ課金が発生するため、**暗黙的キャッシュで十分なら設定しない**。

## オージャストでの適用

展示会ブース制作の見積・図面・安全基準の定型文を先頭に固定し、案件名・日程・特注を末尾に変えるだけで、Claude だけでなく Gemini ルートでもキャッシュが効く。LiteLLM を経由すれば両モデルのキャッシュ戦略を1つの設定で管理できる。

## 出典

- [Tech-SC Blog: Claude Code + LiteLLM + Gemini API（コンテキストキャッシュ活用）](https://blog.tech-sc.co.jp/2026/02/22/claude-code-litellm-gemini-api%ef%bc%9a%e3%82%b3%e3%83%b3%e3%83%86%e3%82%ad%e3%82%b9%e3%83%88%e3%83%88%e3%82%ad%e3%83%a3%e3%83%83%e3%82%b7%e3%83%a5%e3%82%92%e6%b4%bb%e7%94%a8%e3%81%97%e3%81%9fapi%e3%82%b3/)
- [LiteLLM: Auto-Inject Prompt Caching](https://docs.litellm.ai/docs/tutorials/prompt_caching)
- [Google AI Studio: Context Caching](https://aistudio.google.com/docs/caching)
- [Zenn: Gemini Context Cache コスト削減とレイテンシ](https://zenn.dev/bouch/articles/2e84a2a9f2b929)
