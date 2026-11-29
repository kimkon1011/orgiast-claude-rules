# X-0039: Claude Code + LiteLLM + Gemini API プロキシ構成によるコンテキストキャッシュ活用

**AIニュース提案（検証版）**: Claude Code（クライアント）→ LiteLLM（プロキシ）→ Gemini API（バックエンド）の3層構成でGeminiの暗黙的キャッシュを活用し、APIコストを削減する手法について、組織ルール適合性・既存ツールとの重複・実測結果を含めて総合評価する。

観測日: 2026-11-29
出典: Tech-SC Blog (2026-02-22) / Google Gemini API 公式 / LiteLLM 公式ドキュメント
状態: 検証完了（判定: 不採用 — 理由は§4参照）

---

## 1. 概要

### 1.1 記事の主張

Tech-SC Blog の記事「Claude Code + LiteLLM + Gemini API：コンテキストキャッシュを活用したAPIコスト最適化の実践」は、以下の構成を提案する:

```
Claude Code (クライアント)
    ↓ Anthropic 仕様のリクエスト
LiteLLM (プロキシ)
    ↓ Gemini 仕様に変換
Gemini API (バックエンド: gemini-3-flash-preview)
```

LiteLLM をプロキシとして挟むことで、本来 Anthropic の Claude 専用の Claude Code を Gemini API で動作させる。

### 1.2 暗黙的キャッシュの仕組み

Gemini API（2.5以降）には **暗黙的キャッシュ（Implicit Caching）** がデフォルト有効:

| 条件 | 内容 |
|------|------|
| 最小トークン数 | 2,048トークン以上（モデルにより4,096） |
| 一致条件 | プロンプト先頭が完全一致（前方一致） |
| 割引率 | 最大90% off（Gemini 3 Flash時点） |
| 確認方法 | Google AI Studio ダッシュボード（LiteLLM ログは不可） |

Claude Code は「プロジェクト全体像・ツール定義」をプロンプト先頭に置き「最新質問」を末尾に追加する構造のため、前方一致キャッシュと親和性が高い。

### 1.3 記事の設定手順

**config.yaml**:
```yaml
model_list:
  - model_name: claude-sonnet-4-6
    litellm_params:
      model: gemini/gemini-3-flash-preview
      api_key: "os.environ/GEMINI_API_KEY"
      max_tokens: 65536
      temperature: 0.0
      safety_settings:
        - category: HARM_CATEGORY_HARASSMENT, threshold: BLOCK_NONE
        - category: HARM_CATEGORY_HATE_SPEECH, threshold: BLOCK_NONE
        - category: HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: BLOCK_NONE
        - category: HARM_CATEGORY_DANGEROUS_CONTENT, threshold: BLOCK_NONE
litellm_settings:
  drop_params: true
  set_verbose: true
  num_retries: 2
```

### 1.4 記事のコスト削減効果

| 項目 | 数値 |
|------|------|
| 全体入力トークン | 33,097 |
| キャッシュヒット | 32,441（**約98%**） |
| 新規入力 | 656 |
| 通常コスト（キャッシュなし想定） | ~$0.0165 |
| 実際のコスト | ~$0.00195 |
| **削減率** | **約88%** |

---

## 2. 既存の関連ナレッジ（C2 対応）

記事の各主張と、オージャスト組織の既存ツール・知見との対応:

| 記事の主張 | 対応する既存資産 | 備考 |
|-----------|-----------------|------|
| プロンプト先頭固定・キャッシュ効果 | `tools/cache-warm-audit.mjs`, `claude-cost-reporter.mjs`, `delegation-ratio-watch.mjs` ほか。`cache_control` / `cachedContent` 関連: tools 配下 19 ファイル 64 件 | キャッシュ計測基盤は既存 |
| 類似度キャッシュ＋ルーティング＋コスト追跡 | `tools/x0095-cache-router.mjs`, `tools/llm-cache-store.mjs` | X-0095, X-0103 で実装済み |
| LiteLLM プロキシで Claude Code を他モデルへ | `tools/api-billing-guard.mjs:21-22` が `ANTHROPIC_BASE_URL` のホストチェックで proxy 判定・ブロック | **組織ルール抵触** |
| Gemini 経路での推論 | Gemini は現状 billing 停止（cooldown） | 経路自体が利用不可 |
| 委譲パターン（高額→安価LLM） | `tools/llm-ask.mjs`, `codex-do.mjs`, `keyserve-status.mjs`, `cheap-code.mjs` | 既存運用で実現済み |

### 既存の類似提案

| ID | タイトル | 関連性 |
|----|---------|--------|
| X-0039 hydrogen-cache-95 | Gemini 4 Hydrogen × キャッシュ95%割引 | Gemini 直接利用の提案（別アプローチ） |
| X-0069 | プロンプトキャッシュ×モデルルーティングベンチマーク | キャッシュ＋ルーティングの実測ベンチマーク |
| X-0103 | LiteLLM Auto Router prompt cache routing | モデル切替でキャッシュが消えないルーティング |
| X-0067 | Gemini Hydrogen prompt pattern + Grok Bot delegation | 90% コスト削減の委譲パターン |

---

## 3. 実測結果（C3）

2026-11-29 に DeepSeek（openrouter:deepseek/deepseek-v4-flash）経由で実測。Gemini は billing 停止、Groq は quota_wait のため DeepSeek で代替。

### 条件A: 共通文書が先頭・変動部が末尾

| 呼出 | usd | 秒数 | 入力トークン |
|------|-----|------|------------|
| 確認(cold) | 0.000546 | 0.75 | 4,539 |
| 1 | 0.000121 | 0.93 | 4,539 |
| 2 | 0.000118 | 1.14 | 4,539 |
| 3 | 0.000118 | 1.11 | 4,539 |
| 4 | **0.000546** | 0.75 | 4,539 |
| 5 | 0.000118 | 0.63 | 4,539 |

### 条件B: 変動部が先頭・共通文書が後ろ（別文書で再計測）

| 呼出 | usd | 秒数 | 入力トークン |
|------|-----|------|------------|
| 1 | 0.000126 | 1.29 | 4,858 |
| 2 | 0.000125 | 0.87 | 4,858 |
| 3 | 0.000129 | 1.18 | 4,858 |
| 4 | 0.000124 | 0.69 | 4,858 |
| 5 | 0.000124 | 0.68 | 4,858 |

### 実測の解釈

- **cold 費用**: 約 0.000546（確認呼出）
- **割引後費用**: 約 0.000118〜0.000129（cold の約 22% = 約 78% 割引）
- **「共通プレフィックス先頭必須」は再現せず**: 変動部先頭（条件B）でも初回から全回が割引帯
- **制約**: llm-ask の usage にキャッシュヒット件数の欄が無いため、割引がキャッシュ由来かプロバイダ価格差かは断定不能。usd からの推定に留まる

---

## 4. 総合判定（C4）

### 判定: **不採用**（記事の手順は採用せず、既存の委譲・キャッシュ運用を維持）

理由は以下の3点:

1. **組織ルール違反（C2）**: 記事の核は Claude Code を LiteLLM プロキシ経由で Gemini API に向ける構成。`tools/api-billing-guard.mjs:21-22` が `ANTHROPIC_BASE_URL` のホストを検査し、`api.anthropic.com` 以外を proxy と判定してブロックする。組織ルール（Team 定額のみ・API/従量課金禁止）に反するため導入不可。

2. **効果は既存で得ている（C2）**: キャッシュ計測（cache-warm-audit.mjs 等）、類似度キャッシュ（x0095-cache-router.mjs, llm-cache-store.mjs）、委譲（llm-ask / codex-do）は既に稼働。Gemini は billing 停止で経路自体が使えない。

3. **実測で順序効果は再現せず（C3）**: 別文書・変動部先頭でも初回から割引帯。記事の「先頭固定がキャッシュの鍵」という主張を、このレーンで裏づける根拠は得られなかった（N=5/条件のため統計的結論ではない）。

### 部分採用の余地

`llm-ask` の usage 記録にキャッシュ読み取りトークン欄（OpenRouter の `prompt_tokens_details.cached_tokens`）を追加すれば、キャッシュ有無を usd 推定でなく実数で確認できる。これは組織ルールに抵触しない改善であり、kim が望む場合のみ実装を検討する。

### 既存の代替経路

| 目的 | 既存経路 | 状態 |
|------|---------|------|
| 安価LLMへの委譲 | `tools/llm-ask.mjs` (DeepSeek/Groq/Gemini) | 稼働中（Gemini のみ billing 停止） |
| コード実装委譲 | `tools/codex-do.mjs` | 稼働中 |
| キャッシュ計測 | `tools/cache-warm-audit.mjs` | 稼働中 |
| 類似度キャッシュ | `tools/x0095-cache-router.mjs` | 稼働中 |
| キャッシュ永続化 | `tools/llm-cache-store.mjs` | 稼働中 |

---

## 参考情報

- Tech-SC Blog: https://blog.tech-sc.co.jp/2026/02/22/claude-code-litellm-gemini-api...
- LiteLLM 公式ドキュメント（Claude Code - Cut Costs）: https://docs.litellm.ai/docs/proxy/claude_code
- Google Gemini API 価格: https://ai.google.dev/pricing
- Google AI Studio: https://aistudio.google.com/