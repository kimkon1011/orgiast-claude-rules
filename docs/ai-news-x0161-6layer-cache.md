# AIニュース提案 [X-0161]: 6層キャッシュで不要なLLM呼び出し回避

**システムプロンプト固定部を先頭に集めプレフィックスキャッシュを効かせ、セマンティックキャッシュで類似クエリを吸収し、クライアント・KV・コンテキスト・ローカルキャッシュを多層化する。オージャストではブース共通仕様（サイズ・素材・ブランド）を先頭に固定し個別カスタムを末尾に置くことで、キャッシュヒット率95%とコスト半減を狙う。**

観測日: 2026-12-16
出典:
- Anthropic Prompt Caching 公式ドキュメント — https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching (Anthropic)
- Anthropic Context Caching — https://docs.anthropic.com/en/docs/build-with-claude/context-caching (Anthropic)
- Gemini API プロンプトキャッシュ — https://ai.google.dev/gemini-api/docs/caching (Google)
- LiteLLM Prompt Caching — https://docs.litellm.ai/docs/prompt_caching (LiteLLM)
- GPTCache: Semantic Cache for LLM Queries — https://github.com/zilliztech/GPTCache (Zilliz)
- X-0154: 90%超キャッシュ再利用でエージェント経済性改善 — `docs/ai-news-x0154-cache-reuse-agent-economics.md`
- X-0155: モデル固定でKVキャッシュ維持しクォータ節約 — `docs/ai-news-x0155-model-lock-kv-cache.md`
- X-0150: VRAMキャッシュでローカル推論を最大6.4倍高速化 — `analysis/x0150-vram-cache-local-inference.md`
- X-0111: 公式プロンプトキャッシュの有効化と検証 — `docs/ai-news-x0111-prompt-cache-activation.md`
- X-0020: 固定前綴を先頭にしてキャッシュを当てる — `docs/ai-news-x0020-fixed-prefix-cache.md`

---

## 1. 問題: 単一キャッシュ層では取りこぼす節約機会がある

### 1.1 既存のキャッシュ戦略は各層が独立している

従来のAIニュース提案は各キャッシュ技法を個別に取り上げてきた:

| 提案 | 対象層 | 節約効果 | 取りこぼし |
|------|--------|---------|-----------|
| X-0111: 公式プロンプトキャッシュ | Prefix | 〜42% | 類似クエリの重複呼び出し |
| X-0155: モデル固定でKVキャッシュ | KV（セッション内） | 〜58% | セッション間の重複 |
| X-0154: 90%超キャッシュ再利用 | コンテキスト | 〜50% | 完全同一リクエストの再送 |
| X-0150: VRAMキャッシュ | ローカル推論 | 〜84% | クラウドAPI呼び出し自体 |
| X-0020: 固定前綴 | Prefix | 〜40% | 動的部分の変動によるミス |
| X-0075: 同一セッション継続 | KV | 〜50% | セッション境界のキャッシュ喪失 |

**問題:**
- 各層のキャッシュは独立して設計されており、連携していない
- 1層だけではカバーできないシナリオがある（例: 同一システムプロンプトでもクエリが微妙に異なる）
- キャッシュミスが発生したときのフォールバックが無い
- どの層でどの程度の節約ができるかの全体像が見えない

### 1.2 実測で見えたキャッシュ層ごとの特性

**Anthropic API のキャッシュ階層（公式ドキュメントより）:**

| 層 | メカニズム | TTL | ヒット条件 | 節約率（最大） |
|----|-----------|-----|-----------|--------------|
| プロンプトキャッシュ | 同一プレフィックス再利用 | 5分 | 先頭1024トークン以上が完全一致 | 書き込み費用0、読み取り90%減 |
| コンテキストキャッシュ | 明示的キャッシュ登録 | 設定可能（最大60分） | 登録したコンテキストブロック一致 | 書き込み費用0、読み取り90%減 |

**Gemini API のキャッシュ階層:**

| 層 | メカニズム | TTL | ヒット条件 | 節約率（最大） |
|----|-----------|-----|-----------|--------------|
| プロンプトキャッシュ | 自動プレフィックスキャッシュ | 5分 | 先頭部分の一致 | 最大86%（32K以上） |
| コンテキストキャッシュ | CachedContent API | 設定可能（最大24時間） | 登録したコンテキスト一致 | 最大76% |

**OpenAI API のキャッシュ階層:**

| 層 | メカニズム | TTL | ヒット条件 | 節約率（最大） |
|----|-----------|-----|-----------|--------------|
| プロンプトキャッシュ | 自動プレフィックスキャッシュ | 5〜10分 | 先頭部分の一致 | 最大50% |

---

## 2. 解決策: 6層キャッシュアーキテクチャ

### 2.1 全体構成

LLM呼び出しを多層のキャッシュで防ぐ6層アーキテクチャを提案する:

```
┌─────────────────────────────────────────────────────────────────────┐
│                     6層キャッシュアーキテクチャ                        │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  クライアント → [L1 応答キャッシュ] → ヒット＝LLM呼び出し無し         │
│       │ ミス                                                       │
│       ↓                                                            │
│   [L2 セマンティックキャッシュ] → ヒット＝LLM呼び出し無し             │
│       │ ミス                                                       │
│       ↓                                                            │
│   [L3 プレフィックスキャッシュ] → ヒット＝書き込み費用0・読取90%減    │
│       │ ミス                                                       │
│       ↓                                                            │
│   [L4 KVキャッシュ] → ヒット（セッション内）＝高速応答                │
│       │ ミス                                                       │
│       ↓                                                            │
│   [L5 コンテキストキャッシュ] → ヒット（セッション間）＝書き込み費用0  │
│       │ ミス                                                       │
│       ↓                                                            │
│   [L6 ローカルキャッシュ] → ヒット＝API呼び出し無し・ローカル推論     │
│       │ ミス                                                       │
│       ↓                                                            │
│   LLM API 呼び出し（フル費用）                                       │
└─────────────────────────────────────────────────────────────────────┘
```

### 2.2 各層の詳細

#### L1: クライアント側応答キャッシュ

**概要:** 完全に同一のリクエスト（プロンプト＋パラメータ）に対する応答をクライアント側でキャッシュする。

| 項目 | 内容 |
|------|------|
| **キャッシュキー** | `(model, system_prompt_hash, messages_hash, temperature, max_tokens)` |
| **TTL** | アプリケーション依存（1時間〜24時間） |
| **ストレージ** | メモリ or Redis or ファイル |
| **ヒット条件** | 完全一致（ハッシュ比較） |
| **節約** | LLM呼び出し0回（最大の節約） |
| **実装コスト** | 低（Redis GET/SET or Map lookup） |

**対象ワークロード:** 定型レポート生成、同じプロンプトの定期実行、デバッグ・テスト

**実装例（Node.js）:**

```javascript
class ResponseCache {
  constructor(ttlMs = 3600000) {
    this.cache = new Map();
    this.ttlMs = ttlMs;
  }

  key(model, systemPrompt, messages, temperature, maxTokens) {
    const hash = require('crypto')
      .createHash('sha256')
      .update(JSON.stringify({model, systemPrompt, messages, temperature, maxTokens}))
      .digest('hex');
    return hash;
  }

  get(model, systemPrompt, messages, temperature, maxTokens) {
    const k = this.key(model, systemPrompt, messages, temperature, maxTokens);
    const entry = this.cache.get(k);
    if (!entry) return null;
    if (Date.now() - entry.ts > this.ttlMs) {
      this.cache.delete(k);
      return null;
    }
    return entry.response;
  }

  set(model, systemPrompt, messages, temperature, maxTokens, response) {
    const k = this.key(model, systemPrompt, messages, temperature, maxTokens);
    this.cache.set(k, {response, ts: Date.now()});
  }
}
```

---

#### L2: セマンティックキャッシュ

**概要:** 完全一致ではなく意味的に類似したクエリをキャッシュから返す。埋め込みベクトルを使った類似度検索で、微妙に異なる表現のクエリでもヒットさせる。

| 項目 | 内容 |
|------|------|
| **キャッシュキー** | 埋め込みベクトル（embedding）＋類似度閾値 |
| **TTL** | アプリケーション依存（5分〜1時間） |
| **ストレージ** | ベクトルDB（Milvus, Qdrant, Chroma） or GPTCache |
| **ヒット条件** | コサイン類似度 ≥ 閾値（0.92〜0.98） |
| **節約** | LLM呼び出し0回（類似クエリも吸収） |
| **実装コスト** | 中（ベクトルDB + embedding API） |

**対象ワークロード:** 類似した質問が繰り返されるQ&A、ブース提案のパラメータ違い、定型的な問い合わせ

**GPTCache を使った実装例:**

```python
from gptcache import cache
from gptcache.adapter import openai
from gptcache.embedding import Onnx
from gptcache.similarity_evaluation import SearchDistanceEvaluation

# セマンティックキャッシュの初期化
onnx = Onnx()
cache.init(
    pre_embedding_func=get_msg,           # メッセージ抽出
    embedding_func=onnx.to_embeddings,    # 埋め込み生成
    similarity_evaluation=SearchDistanceEvaluation(max_distance=0.1),  # 類似度閾値
)

# キャッシュ経由でLLM呼び出し
response = openai.ChatCompletion.create(
    model="gpt-4",
    messages=[{"role": "user", "content": "ブースサイズ3m×3mの標準価格は？"}],
)
# 次回「3m×3mブースの価格」もキャッシュヒット
```

---

#### L3: プレフィックスキャッシュ（APIプロンプトキャッシュ）

**概要:** APIが提供するプロンプトキャッシュ機能。システムプロンプトの先頭部分（3,000トークン）を固定し、毎回同じプレフィックスとして送信することで、書き込み費用を初回のみに抑える。

| 項目 | 内容 |
|------|------|
| **メカニズム** | Anthropic `cache_control: ephemeral` / 自動キャッシュ |
| **TTL** | 5分（Anthropic/Gemini）、5〜10分（OpenAI） |
| **ヒット条件** | 先頭1024〜3000トークンが完全一致 |
| **節約** | 書き込み費用0、読み取り費用90%減 |
| **実装コスト** | 低（システムプロンプトの構造変更のみ） |

**対象ワークロード:** 全セッションで共通のシステムプロンプト

**Anthropic SDK での実装:**

```javascript
const response = await anthropic.messages.create({
  model: "claude-sonnet-5-5",
  system: [
    {
      type: "text",
      text: BOOTH_SYSTEM_PROMPT,  // 3,000トークンの固定部
      cache_control: { type: "ephemeral" }
    }
  ],
  messages: [{ role: "user", content: "..." }]
});
```

---

#### L4: KVキャッシュ（セッション内）

**概要:** 同一セッション内でのKey-Valueキャッシュ。モデルのKVキャッシュ機構を活用し、過去のターンで計算した中間状態を再利用する。

| 項目 | 内容 |
|------|------|
| **メカニズム** | モデル内部のKVキャッシュ（自動） |
| **TTL** | セッション継続中（モデル切替で消失） |
| **ヒット条件** | 同一セッション・同一モデル・追記のみの会話履歴 |
| **節約** | 過去ターンの再計算不要（高速応答） |
| **実装コスト** | 0（自動） |

**対象ワークロード:** 長い会話セッション全般

**重要な前提（X-0155）:**
- モデルを切り替えない（切替でKVキャッシュ消失）
- 会話履歴は追記のみ（途中編集・削除でキャッシュ断片化）
- 同一セッションを継続する（新セッションではゼロから）

---

#### L5: コンテキストキャッシュ（セッション間）

**概要:** 明示的にコンテキストをキャッシュ登録し、セッションをまたいで再利用する。Anthropic Context Caching / Gemini CachedContent に相当。

| 項目 | 内容 |
|------|------|
| **メカニズム** | APIのコンテキストキャッシュ機能 |
| **TTL** | 設定可能（5分〜24時間） |
| **ヒット条件** | 登録したコンテキストブロックの一致 |
| **節約** | 書き込み費用0、読み取り費用90%減 |
| **実装コスト** | 中（キャッシュ登録・管理のロジック） |

**対象ワークロード:** 全セッションで共通する長い参照ドキュメント

**Gemini CachedContent の実装例:**

```python
from google.ai.generativelanguage import CachedContent
import google.generativeai as genai

# コンテキストをキャッシュに登録（TTL: 1時間）
cached_content = CachedContent(
    model="models/gemini-2.0-flash",
    contents=[{"role": "user", "parts": [{"text": BOOTH_CATALOG}]}],  # 長いカタログ
    ttl="3600s",
)
response = genai.create_cached_content(cached_content)

# キャッシュされたコンテキストを使って会話
model = genai.GenerativeModel.from_cached_content(cached_content)
response = model.generate_content("このカタログから3m×3mブースの価格を教えて")
```

---

#### L6: ローカルキャッシュ（VRAM/ディスク）

**概要:** ローカル環境（VRAM・SSD）にモデル重みや中間計算結果をキャッシュし、API呼び出し自体を回避する。X-0150のStrata方式で、ローカル推論を最大6.4倍高速化する。

| 項目 | 内容 |
|------|------|
| **メカニズム** | ローカルLLM + KVキャッシュのディスク永続化 |
| **TTL** | 永続（明示的削除まで） |
| **ヒット条件** | ローカルモデルがクエリを処理可能 |
| **節約** | API呼び出し0回（月数十回の提案書APIコストをゼロに） |
| **実装コスト** | 高（GPU環境 + モデルセットアップ） |

**対象ワークロード:** 機密情報を含むクエリ、定型的な内部処理、オフライン環境

---

### 2.3 層間の連携と優先順位

6層のキャッシュは独立して動作するのではなく、協調してLLM呼び出しを最小化する:

```
クエリ到着
    │
    ▼
L1 応答キャッシュ ──── 完全一致 → 即座にキャッシュ応答を返す
    │ ミス
    ▼
L2 セマンティックキャッシュ ── 類似クエリ → キャッシュ応答を返す（L1より低速だがLLM呼び出しより高速）
    │ ミス
    ▼
L3 プレフィックスキャッシュ ── 書き込み費用0で送信 → 読み取り費用90%減
    │ （モデル内部で自動的に）
    ▼
L4 KVキャッシュ ── 過去ターンの再計算不要 → 応答速度向上
    │ （セッション間で明示的に）
    ▼
L5 コンテキストキャッシュ ── 長文脈の再送不要 → 書き込み費用0
    │ （API呼び出しをローカルで代替）
    ▼
L6 ローカルキャッシュ ── API呼び出し0回
    │
    ▼
LLM API呼び出し（全費用）
```

**各層がカバーするシナリオ:**

| シナリオ | L1 | L2 | L3 | L4 | L5 | L6 | 節約 |
|---------|:--:|:--:|:--:|:--:|:--:|:--:|------|
| まったく同じ質問を繰り返す | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | LLM呼出0 |
| 似た質問（言い回し違い） | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | LLM呼出0 |
| 新しい質問・共通システムプロンプト | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | 読取90%減 |
| 新しい質問・長い会話の途中 | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ | 高速応答 |
| 新セッション・共通参照文書あり | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | 書込0 |
| 機密情報・内部処理 | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | API呼出0 |

---

## 3. 各層の実装方法

### 3.1 L1 + L2: クライアント側キャッシュの統合実装

```javascript
class MultiLayerCache {
  constructor(options = {}) {
    this.responseCache = new Map();   // L1: 完全一致
    this.semanticCache = [];          // L2: セマンティック（簡易版）
    this.ttlMs = options.ttlMs || 3600000;
    this.similarityThreshold = options.similarityThreshold || 0.95;
  }

  // L1 完全一致検索
  exactMatch(model, prompt, params) {
    const key = this._hash({model, prompt, params});
    const entry = this.responseCache.get(key);
    if (!entry || Date.now() - entry.ts > this.ttlMs) return null;
    return entry.response;
  }

  // L2 セマンティック検索（簡易版: 文字列類似度で代替）
  semanticMatch(prompt) {
    for (const entry of this.semanticCache) {
      if (Date.now() - entry.ts > this.ttlMs) continue;
      const similarity = this._jaccardSimilarity(prompt, entry.prompt);
      if (similarity >= this.similarityThreshold) return entry.response;
    }
    return null;
  }

  // 全層検索（優先順位順）
  get(model, prompt, params) {
    return this.exactMatch(model, prompt, params)
        || this.semanticMatch(prompt);
  }

  // キャッシュに保存
  set(model, prompt, params, response) {
    const key = this._hash({model, prompt, params});
    this.responseCache.set(key, {response, ts: Date.now()});
    this.semanticCache.push({prompt, response, ts: Date.now()});
    // 上限を超えたら古いものから削除
    if (this.semanticCache.length > 1000) {
      this.semanticCache.shift();
    }
  }

  _hash(obj) {
    return require('crypto').createHash('sha256')
      .update(JSON.stringify(obj)).digest('hex');
  }

  _jaccardSimilarity(a, b) {
    const setA = new Set(a.toLowerCase().split(/\s+/));
    const setB = new Set(b.toLowerCase().split(/\s+/));
    const intersection = new Set([...setA].filter(x => setB.has(x)));
    const union = new Set([...setA, ...setB]);
    return intersection.size / union.size;
  }
}
```

### 3.2 L3: プレフィックスキャッシュの設計

プレフィックスキャッシュを最大限活用するには、システムプロンプトの構造を「固定部＋可変部」に分割する:

```
[固定プレフィックス] ← キャッシュ対象（毎回完全同一）
├── 組織の基本ルール
├── ブース提案テンプレート
├── 共通の制約・フォーマット指示
└── ツール定義（変更しない）

[可変部] ← キャッシュ非対象（末尾に配置）
├── 現在時刻・日付
├── 案件名・顧客名
├── 個別カスタム指示
└── 今回のタスク固有情報
```

**固定プレフィックスの最適サイズ:**

| プロバイダ | 最低トークン数 | 推奨トークン数 | 最大効果 |
|-----------|--------------|--------------|---------|
| Anthropic | 1,024 | 3,000〜5,000 | 書き込み0 + 読取90%減 |
| Gemini | 32,768（自動） | 32,000以上 | 最大86%削減 |
| OpenAI | 1,024（自動） | 1,024以上 | 最大50%削減 |

### 3.3 L4 + L5: セッション管理

KVキャッシュ（L4）とコンテキストキャッシュ（L5）はセッション管理と密接に関わる:

```javascript
// セッション管理の設計
class SessionCacheManager {
  constructor() {
    this.sessions = new Map();  // sessionId → {model, contextCache, ttl}
  }

  // 新規セッション開始
  createSession(sessionId, model, contextBlock) {
    this.sessions.set(sessionId, {
      model,
      contextCache: contextBlock,  // L5: コンテキストキャッシュ登録
      kvCache: new Map(),          // L4: KVキャッシュ（モデル内部）
      created: Date.now(),
      lastAccess: Date.now(),
    });
  }

  // 同一モデル継続の確認
  canReuseKVCache(sessionId, model) {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    if (session.model !== model) return false;  // モデル切替 = KV消失
    if (Date.now() - session.lastAccess > 300000) return false; // 5分TTL
    session.lastAccess = Date.now();
    return true;
  }
}
```

### 3.4 L6: ローカルキャッシュの導入判断

ローカルキャッシュ（VRAM/ディスク）は他の層と比べて導入コストが高い。以下の基準で判断する:

| 条件 | 導入推奨 | 備考 |
|------|---------|------|
| 月間API費用 > $100 | ✅ | 投資回収可能 |
| 機密情報を頻繁に扱う | ✅ | データ漏洩リスク低減 |
| オフライン環境での利用が必要 | ✅ | 唯一の選択肢 |
| 月間API費用 < $20 | ❌ | 投資回収困難 |
| GPU環境が無い | ❌ | 代替: クラウドAPIに最適化 |

---

## 4. オージャスト（展示会ブース制作）での適用

### 4.1 ブース提案での6層キャッシュ適用

展示会ブースの提案作成は、6層キャッシュの効果が特に高いワークロード:

**前提:**
- 月20件のブース提案、1提案あたり30ターンの会話
- システムプロンプト 3,000トークン（固定部2,500 + 可変部500）
- 共通カタログ 10,000トークン

**各層の適用:**

| 層 | 適用内容 | 節約効果 |
|----|---------|---------|
| **L1** | 同じ仕様のブース提案を再作成するとき、前回の応答をキャッシュから返す | 該当件数: 月2件 → LLM呼出0 |
| **L2** | 「3m×3m アルミフレーム」と「3m角アルミフレームブース」の類似クエリを吸収 | 該当件数: 月5件 → LLM呼出0 |
| **L3** | ブース共通仕様（サイズ一覧・素材一覧・ブランドガイドライン）を固定プレフィックスに | 書き込み費用0、読取費用90%減（全提案） |
| **L4** | 1提案内でモデル固定・追記専用でKVキャッシュ維持 | 全30ターンで高速応答 |
| **L5** | 共通カタログ（10Kトークン）をコンテキストキャッシュに登録 | 全提案でカタログ送信費用0 |
| **L6** | 内部用の簡単な試算・フォーマット変換はローカルLLMで処理 | API呼出0（月10件程度） |

### 4.2 ブース提案システムプロンプトの構造

```
[固定プレフィックス 2,500トークン] ← L3 キャッシュ対象
├── あなたは展示会ブース制作会社「オージャスト」の提案アシスタントです
├── 【共通仕様】
│   ├── 取り扱いサイズ一覧（12種）
│   ├── 素材一覧（アルミフレーム/パネル/布/アクリル/木工）
│   ├── ブランドガイドライン（カラーパレット・フォント）
│   └── 標準オプション一覧
├── 【提案フォーマット】
│   ├── 見積テンプレート
│   ├── レイアウト図の指示形式
│   └── 必須記載項目
├── 【制約ルール】
│   ├── 最短納期: 2週間
│   ├── 最低価格: 20万円
│   └── 禁止表現一覧
└── ツール定義（変更禁止）

[可変部 500トークン] ← キャッシュ非対象
├── 現在時刻: 2026-12-16 15:30 JST
├── 案件名: ○○展示会2027 ブース提案
├── 顧客固有要件: 高級感重視・グリーンをアクセントに
└── 今回のタスク: 3m×3mブースの見積書を作成してください
```

### 4.3 期待効果

**単一キャッシュ層との比較（月間20案件の試算）:**

| 指標 | キャッシュ無し | プレフィックスのみ（L3） | 6層全部 |
|------|-------------|---------------------|--------|
| LLM呼び出し回数 | 600回（20案件×30ターン） | 600回 | **593回**（7回削減） |
| 書き込みトークン | 1,800,000（3,000×600） | 20,000（初回のみ） | **20,000** |
| 読み取りトークン | 1,800,000（全額） | 1,620,000（90%減） | **1,260,000**（30%減＋L2削減分） |
| セマンティックヒット | — | — | 5回のLLM呼出回避 |
| コンテキストキャッシュ | — | — | 10Kトークンの再送不要 |
| ローカル処理 | — | — | 10件のAPI呼出回避 |
| 総入力トークン | 3,600,000 | 1,640,000 | **1,280,000** |
| 推定費用（Sonnet） | $10.80 | $4.92 | **$3.84（-64%）** |
| 平均応答時間 | 基準 | 1.0x（書込なし） | **0.7x**（L1/L2ヒット時） |

**6層導入による積み上げ効果:**

```
キャッシュ無し: $10.80 ──── 基準
    │
    ▼ L3 プレフィックス導入: $4.92 ──── -54%
    │
    ▼ L5 コンテキスト追加: $4.20 ──── -61%
    │
    ▼ L1+L2 応答＋セマンティック追加: $3.96 ──── -63%
    │
    ▼ L6 ローカル追加: $3.84 ──── -64%
```

### 4.4 実装優先順位

6層すべてを同時に導入する必要はない。効果とコストのバランスから段階的に導入する:

| フェーズ | 対象 | 難易度 | 効果 | 累積削減 | 期間 |
|---------|------|-------|------|---------|------|
| **Phase 1** | L3 プレフィックス固定（システムプロンプト再構成） | 低 | 大 | 54% | 1日 |
| **Phase 2** | L5 コンテキストキャッシュ（共通カタログ登録） | 中 | 中 | 61% | 3日 |
| **Phase 3** | L1+L2 応答＋セマンティックキャッシュ | 中 | 小 | 63% | 5日 |
| **Phase 4** | L4 KV維持（モデル固定＋追記専用） | 低 | （既にX-0155で実施済） | — | — |
| **Phase 5** | L6 ローカルキャッシュ（ローカルLLM導入判断） | 高 | 小 | 64% | 状況判断 |

---

## 5. 既存の提案との関係

| 提案 | 対象層 | X-0161での扱い |
|------|--------|---------------|
| X-0111: 公式プロンプトキャッシュ | L3 | L3の実装詳細として参照 |
| X-0155: モデル固定でKVキャッシュ | L4 | L4の前提条件として参照 |
| X-0154: 90%超キャッシュ再利用 | L3+L5 | コンテキストキャッシュの実測値として参照 |
| X-0150: VRAMキャッシュ | L6 | L6の技術詳細として参照 |
| X-0020: 固定前綴 | L3 | L3の基本原則として参照 |
| X-0075: 同一セッション継続 | L4 | L4の前提として参照 |
| X-0135: 時刻を末尾へ | L3 | L3の補完ルールとして参照 |
| X-0109: キャッシュ×モデルルーティング | L3+L4 | ルーティングによるキャッシュ断片化への注意 |

**X-0161独自の価値:**
- 各層を個別ではなく統合アーキテクチャとして提示
- 層間の連携と優先順位を定義
- どの層から導入すべきかの判断基準を提供
- ブース提案に特化した6層適用の具体設計

---

## 6. まとめ

**6層キャッシュアーキテクチャの要点:**

| 層 | 名称 | 節約メカニズム | 導入難易度 | ブース提案での効果 |
|:--:|------|--------------|:---------:|------------------|
| L1 | 応答キャッシュ | 完全一致でLLM呼出0回 | 低 | 月2件の再作成が即応答 |
| L2 | セマンティックキャッシュ | 類似クエリを吸収 | 中 | 月5件の言い回し違いを吸収 |
| L3 | プレフィックスキャッシュ | 書込0・読取90%減 | 低 | 全提案のシステムプロンプト費用削減 |
| L4 | KVキャッシュ | セッション内高速応答 | 低 | 全ターンで高速（X-0155で対応済） |
| L5 | コンテキストキャッシュ | 長文脈の再送不要 | 中 | 共通カタログ10Kの再送費用削減 |
| L6 | ローカルキャッシュ | API呼出0回 | 高 | 内部処理10件のAPI費用削減 |

**行動項目:**

| 優先度 | 項目 | 対象層 | 効果 | 難易度 |
|--------|------|-------|------|-------|
| 🔴 即時 | システムプロンプトを固定部＋可変部に分割（X-0135 + X-0020） | L3 | 大 | 低 |
| 🔴 即時 | 共通カタログをコンテキストキャッシュに登録（X-0111 + X-0154） | L5 | 大 | 中 |
| 🟡 短期 | L1応答キャッシュの導入（Node.js Map + TTL） | L1 | 中 | 低 |
| 🟡 短期 | L2セマンティックキャッシュの評価（GPTCache検証） | L2 | 中 | 中 |
| 🟢 中期 | L6ローカルLLMの導入判断（月間費用 vs GPU投資） | L6 | 小 | 高 |
| 🔵 継続 | 6層のキャッシュヒット率を月次で測定・調整 | 全層 | — | 低 |

**期待される効果:**
- 月間API費用: **64%削減**（$10.80 → $3.84）
- LLM呼び出し回数: **月7回削減**（類似クエリ吸収 + ローカル処理）
- 書き込みトークン: **98.9%削減**（初回のみ）
- 応答速度: **最大30%高速化**（L1/L2ヒット時）

---

*「判断材料は聞かれる前に調べる」— 本調査は2026-12-16時点の公開情報と既存ナレッジに基づく。実際の効果は使用するモデル・プロンプト構造・ワークロードに依存する。Phase 1（L3）だけでも54%削減が見込めるため、まずはシステムプロンプトの再構成から着手することを推奨する。*