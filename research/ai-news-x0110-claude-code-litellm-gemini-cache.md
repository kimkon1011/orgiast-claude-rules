# AIニュース提案 [X-0110]: Claude Code × LiteLLM × Gemini 暗黙的キャッシュ — プロキシ経由で 88% コスト削減

**Claude Code を LiteLLM プロキシ経由で Gemini API に繋ぎ、Gemini の暗黙的キャッシュ（Implicit Caching）を活用することで入力トークンコストを約 88% 削減（98% キャッシュヒット）。`drop_params: true` による Anthropic 固有パラメータ除去と temperature 固定が鍵。**

観測日: 2026-12-03
出典: Tech-SC ブログ — https://blog.tech-sc.co.jp/2026/02/22/claude-code-litellm-gemini-api%EF%BC%9A%E3%82%B3%E3%83%B3%E3%83%86%E3%82%AD%E3%82%B9%E3%83%88%E3%82%AD%E3%83%A3%E3%83%83%E3%82%B7%E3%83%A5%E3%82%92%E6%B4%BB%E7%94%A8%E3%81%97%E3%81%9Fapi%E3%82%B3/

---

## 1. 概要

LiteLLM をプロキシサーバーとして挟み、Claude Code（Anthropic 仕様 API クライアント）からのリクエストを Gemini 仕様に変換・ルーティングする構成。Gemini API が持つ「暗黙的キャッシュ（Implicit Caching）」を活用することで、プロンプト入力トークンの大部分を割引価格で処理できる。

**連携アーキテクチャ:**
- **クライアント:** Claude Code（Anthropic 仕様 API リクエスト）
- **プロキシ:** LiteLLM（リクエスト変換・ルーティング）
- **バックエンド:** Gemini API（`gemini-3-flash-preview`）

## 2. Gemini 暗黙的キャッシュの仕組み

Gemini API には「暗黙的キャッシュ（Implicit Caching）」という自動適用のキャッシュ機構がある。以下の条件を両方満たすと、明示的なキャッシュ設定なしに自動でキャッシュが効く：

| 条件 | 詳細 |
|------|------|
| **最小サイズ** | プロンプトが **2,048 トークン以上** |
| **前方一致** | プロンプトの **先頭部分が完全一致** していること |

Claude Code は「プロジェクトの全体像やツール定義」をプロンプトの先頭に固定配置し、「ユーザーの最新の質問」を末尾に追加する構造のため、この前方一致条件と完璧にマッチする。

**料金体系（Gemini 3 Flash-preview の場合）:**

| 状態 | 単価（$ / 1M tokens） |
|------|----------------------|
| 通常入力 | $0.50 |
| キャッシュ作成（Write） | $0.50（割増なし） |
| キャッシュ読取（Read） | **$0.05（90%オフ）** |

## 3. LiteLLM 設定の肝（config.yaml）

```yaml
model_name: claude-sonnet-4-6        # Claude Code が認識するモデル名
litellm_params:
  model: gemini/gemini-3-flash-preview  # 実際のバックエンド
  temperature: 0.0                     # キャッシュ安定化のため固定
  safety_settings:
    harassment: BLOCK_NONE             # コード実行時の誤ブロック防止
    hate_speech: BLOCK_NONE
    sexually_explicit: BLOCK_NONE
    dangerous_content: BLOCK_NONE
  drop_params: true                    # ★最重要: Anthropic固有パラメータ除去
```

### `drop_params: true` が重要な理由

Claude Code はリクエストに Anthropic 固有のキャッシュコントロールタグ（`ephemeral` など）を付与する。これらを Gemini API に素通しするとエラーになる。`drop_params: true` により LiteLLM が適切に無視する。

### `temperature: 0.0` がキャッシュ効率の鍵

Gemini の暗黙的キャッシュは「リクエスト条件の完全一致」を好む。temperature がリクエストごとにばらつくとキャッシュミスが増える。固定値（0.0）にすることでキャッシュヒット率を安定させる。

## 4. 測定結果とコスト試算

**Google AI Studio ダッシュボード実測:**

| 項目 | トークン数 | 割合 |
|------|-----------|------|
| 全体入力トークン | 33,097 | 100% |
| キャッシュヒット（既存読み取り） | 32,441 | **98.0%** |
| 新規入力（非キャッシュ） | 656 | 2.0% |

**コスト比較（1リクエストあたり）:**

| 状態 | 計算式 | 金額 |
|------|--------|------|
| キャッシュなし想定 | 33,097 × $0.50 / 1M | **約 $0.0165** |
| 実際（キャッシュ活用） | (32,441 × $0.05 / 1M) + (656 × $0.50 / 1M) | **約 $0.00195** |
| **削減率** | | **約 88% 削減** |

3.3万トークンのリクエストで通常の **約 1/8** 以下になっている。

## 5. 注意点: LiteLLM ログの誤読に注意

LiteLLM のログに `cache_hit=False` と出ても、それは **LiteLLM 自身の内部キャッシュ（Redis 等）** の状態を示すものであり、Gemini API 側のコンテキストキャッシュの成否とは **無関係**。真の確認には **Google AI Studio のダッシュボード** を使う必要がある。

| ログ | 意味 |
|------|------|
| LiteLLM `cache_hit=False` | LiteLLM 内部キャッシュ未ヒット（Gemini とは無関係） |
| AI Studio ダッシュボード | Gemini 側の実際のキャッシュヒット率（真の指標） |

## 6. オージャストへの示唆

| 観点 | 示唆 |
|------|------|
| **既存構成との相性** | 現行構成は `codex-do` による他AI委譲（Gemini/DeepSeek/Grok 等）を OpenRouter 経由で実現している。この記事の LiteLLM プロキシ構成は **OpenRouter ルートとは独立した別経路**として、Claude Code（高コスト）→ Gemini（低コスト）の直接的なパイプラインを追加する選択肢になる |
| **X-0056（Praxis ルーティング）との補完** | Praxis は 40-70% 削減のルーティング最適化を提供。本記事の Gemini 暗黙的キャッシュ（88%削減）は **レイヤーが異なる** — Praxis がルーター選択による最適化なら、本記事はバックエンドモデルのキャッシュ機構そのものの活用。併用で相乗効果が期待できる |
| **Claude Code の利用シーン限定での有効性** | この手法は「Claude Code クライアントを Gemini に繋ぐ」構成のため、Claude Code のツール連携・エージェント機能を維持しつつコスト削減できる。一方、`gemini-3-flash-preview` の性能が十分なタスク（コードレビュー・軽い実装・分類・要約）でのみ有効 |
| **安全設定緩和のトレードオフ** | `safety_settings: BLOCK_NONE` はコード実行時の誤ブロック防止に有効だが、悪意のあるコード生成リスクが高まる。信頼された CI 環境や隔離された作業用セッションでの使用が前提 |
| **温度固定の制約** | `temperature: 0.0` 固定は生成の多様性を抑制する。クリエイティブなタスク（企画立案・デザイン提案など）には不向き。`drop_params: true` はそのままに温度だけ変更可能だが、その場合キャッシュ効率が低下する |

### 6.1 関連ナレッジ

| ナレッジ | 関係 |
|----------|------|
| X-0056 (Praxis routing + cache, 40-70%削減) | ルーター最適化による削減。本記事はバックエンドモデルのキャッシュ機構活用で異なるレイヤー |
| X-0066 (prompt cache + agent loop) | 単一モデルループのキャッシュ効率。本記事はクロスモデルプロキシでのキャッシュ活用 |
| X-0103 (LiteLLM Auto Router × プロンプトキャッシュ) | LiteLLM 導入がキャッシュを壊さない理論的裏付け。本記事は LiteLLM 経由で Gemini 暗黙的キャッシュを実測した事例 |
| X-0111 (Infron vs OpenRouter routing cache cost) | ルーター間のコスト比較。本記事はクライアント（Claude Code）を別モデルに繋ぐプロキシアーキテクチャの視点 |

## 7. まとめ

LiteLLM をプロキシに使った Claude Code → Gemini API 接続は、**Gemini の暗黙的キャッシュ**を活用することで入力コストを約 **88% 削減**（98% キャッシュヒット）できる実用的な手法。Claude Code の「前方固定 + 後方可変」というプロンプト構造が Gemini の前方一致キャッシュと極めて相性が良いことが鍵。

オージャストの構成では、OpenRouter 経由の他AI委譲とは別に、**Claude Code クライアントを Gemini に直接繋ぐ LiteLLM プロキシ**を追加することで、コードレビュー・分類・要約などの一定品質で十分なタスクのコストを大幅に削減できる可能性がある。ただし `safety_settings` 緩和と `temperature` 固定による制約を理解した上での部分適用が現実的。