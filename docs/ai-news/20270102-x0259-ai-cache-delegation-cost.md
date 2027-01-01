# X-0259: 5大AIのキャッシュ・委譲・コスト削減——実測に基づく手順と比較

> **観測日**: 2027-01-02
> **テーマ**: Claude Code / OpenAI Codex CLI / Gemini / Grok のプロンプトキャッシュと委譲戦略を横断比較——実測データに基づくコスト削減手順
> **出典**: 各AI公式ドキュメントおよび実測検証記事の横断調査

---

## 1. 概要

AI API の利用コストにおいて、**プロンプトキャッシュの活用** と **タスク委譲（サブエージェント分割）** は最大の削減レバーである。しかし、各AI（Claude / Codex / Gemini / Grok）でキャッシュの有効期限・料金体系・推奨プラクティスは異なり、「どのAIで何を意識すべきか」を横断的に把握している事業者は少ない。

本稿では、2026年〜2027年初頭の各AI公式ドキュメントと実測検証データをもとに、**5大AIのキャッシュ・委譲・コスト削減を統一フォーマットで比較** し、具体的な手順と推奨構成を提示する。

---

## 2. キャッシュ料金比較（2027年1月時点）

| 項目 | Claude Code | OpenAI Codex CLI | Gemini | Grok |
|------|------------|------------------|--------|------|
| **通常入力** | $3.00/M | $2.50~$15/M | $0.10~$2.50/M | $2.00~$3.00/M |
| **キャッシュヒット** | $0.30/M (0.1×) | $0.125~$1.50/M (0.05×) | $0.005~$0.125/M (0.05×) | $0.50/M (0.25×) |
| **キャッシュ書き込み** | $3.75/M (5分) / $6.00/M (1時間) | $3.125~$18.75/M (1.25×) | 無料→2027/1/12以降 1.25× | 自動（追加料金なし） |
| **TTL** | 5分 / 1時間 | 30分 / 12時間（新モデル） | 最低5分（保証） | 可変（負荷によりevictionあり） |
| **委譲（subagent）** | 別会話・別キャッシュ | Codex CLI サブタスク | 別セッション | 別 conversation_id |
| **独自機能** | プレフィックス・スタガリング | `prompt_cache_key` | 暗黙的キャッシュ（デフォルトON） | スティッキールーティング |

**観察**: Gemini はキャッシュヒット時の割引率が最大（95%オフ）だが、課金体系が2027年1月12日に変わる。Claude Code は委譲・スタガリングの仕組みが最も洗練されている。Codex CLI は `prompt_cache_key` による明示的キャッシュ制御が強力。Grok はスティッキールーティングによる実装上はシンプルな最適化が特徴。

---

## 3. Claude Code: キャッシュ＋委譲の最適化

### 3.1 キャッシュ構造

Claude Code のキャッシュは3層構造（システムプロンプト → プロジェクトコンテキスト → 会話履歴）で、**完全一致のプレフィックスキャッシュ** として動作する。

| 種別 | TTL | 書き込みコスト | ヒット時コスト |
|------|-----|--------------|--------------|
| `ephemeral_5m` | 5分 | $3.75/M | $0.30/M (1/12.5) |
| `ephemeral_1h` | 1時間 | $6.00/M | $0.30/M (1/20) |

### 3.2 実測データ（yossuli の検証より）

| 指標 | キャッシュ有効 | 76分後（切れ） |
|------|--------------|--------------|
| Notion書き出しコスト | **$0.49** | **$3.65（7.5倍）** |
| キャッシュ再利用率 | 97.4% | 64.5% |
| セッション合計 | $3.64 | $6.80（+86.8%） |

**出典**: [Claude Code Prompt Cache Cost Analysis](https://zenn.dev/studist/articles/claude-code-prompt-cache-cost-analysis) — yossuli

### 3.3 サブエージェント委譲の損益分岐

サブエージェントは **親と別の会話（別キャッシュ）** を持つ。委譲の経済性は以下で決まる：

```
T* = (P_worker × W_worker + O_worker × Out_worker) / ((V − S) × R_parent)
```

- **安いモデル（Haiku）に委譲**: 1ターンで損益分岐
- **高いモデル（Opus）に委譲**: 5ターン程度必要
- **原則**: 「難しさ」ではなく「ボリューム」を委譲する

### 3.4 プレフィックス・スタガリング

動的ワークフローでは、複数エージェントの初回リクエストを最大5秒保留し、同一プレフィックスをキャッシュに乗せる：

| エージェント数 | 削減率 |
|--------------|--------|
| 5 | 74% |
| 16 | 86% |
| 50 | 90% |

**出典**: [Claude Code Prompt Caching Docs](https://code.claude.com/docs/en/prompt-caching)

---

## 4. OpenAI Codex CLI: キャッシュ＋prompt_cache_key

### 4.1 キャッシュ構造

Codex CLI では **30分（標準）または12時間（新モデル）** のTTLを持つキャッシュが提供される。キャッシュヒット時は通常入力の **1/20（0.05×）** と Claude よりさらに安い。

| 項目 | 料金 |
|------|------|
| 通常入力 | モデル依存（$2.50〜$15/M） |
| キャッシュヒット | 0.05×（1/20） |
| キャッシュ書き込み | 1.25× |

### 4.2 キャッシュミスの主原因（実測）

Parth Gupta の分析（2026年後半）によると、**キャッシュミスの91%は自己原因**：

| 原因 | 影響 |
|------|------|
| ツールリストのトリミング（47→42） | 完全ミス |
| 過去のツール出力の編集 | 完全ミス |
| 動的システムプロンプトの変更 | 毎ターンミス |
| モデル途中変更 | ほぼ完全ミス（0〜12K cached） |

### 4.3 最適化手順

1. **ツール定義は常に完全版を送信** — `tool_choice` / `allowed_tools` で制御（削除しない）
2. **会話履歴は追記専用** — 過去の発言を編集・削除しない
3. **`prompt_cache_key` を活用** — 同一リポジトリの並列セッション間でキャッシュ共有
4. **`configuration_update` で思考努力を変更** — プロンプト変更によるキャッシュ破壊を回避
5. **モデル途中変更を避ける** — 戻してもオーバーヘッドが発生

**出典**: [OpenAI Prompt Caching Guide](https://developers.openai.com/api/docs/guides/prompt-caching)

---

## 5. Gemini: 暗黙的キャッシュとプロンプト設計

### 5.1 暗黙的キャッシュ（デフォルトON）

Gemini 2.5 以降は **暗黙的キャッシュがデフォルトで有効**。オプトイン不要で最大95%オフの割引が適用される。

| モデル世代 | 割引率 | 最低トークン数 |
|-----------|--------|--------------|
| Gemini 4 (Neon/Carbon/Helium/Hydrogen) | **95%オフ（0.05×）** | 4,096 tokens |
| Gemini 3.8/3.6 Flash | 90%オフ（0.10×） | 4,096 tokens |

### 5.2 固定プレフィックス順（絶対ルール）

Gemini 4 のプロンプト順序は固定：

```
model config/tools → function declarations → system_instruction → conversation history → user input
```

**最適化のポイント**:
- **静的フィールドを先頭に**: `thinking_level`、非遅延 `tools`、`system_instruction`、共有ファイルURI
- **可変データを末尾に**: タイムスタンプ、リクエストID、UUID、ユーザークエリ
- **毎ターン同一の `tools` / `system_instruction` / `generation_config` を再送**

### 5.3 よくあるキャッシュ破壊パターン

| パターン | 影響 |
|---------|------|
| 途中で `thinking_level` 変更 | プレフィックス100%無効化 |
| 非遅延 `tools` の並び替え | tools + instruction + 会話履歴が無効化 |
| `system_instruction` にタイムスタンプ | instruction + 会話履歴が無効化 |
| フォローアップでツール省略 | 毎ターンプレフィックスが変化 |

### 5.4 2027年1月12日の変更

有料キャッシュ書き込みが始まる（1.25×）。`cache_control` でオプトアウト可能。

**出典**: [Google AI Studio — Context Caching](https://aistudio.google.com/docs/caching)

---

## 6. Grok: スティッキールーティングとシンプル最適化

### 6.1 キャッシュ構造

Grok API は自動キャッシュ + **スティッキールーティング** で動作。同一 `prompt_cache_key`（または `x-grok-conv-id` ヘッダー）のリクエストを同一サーバーにルーティングし、キャッシュヒット率を最大化する。

| 項目 | 料金 |
|------|------|
| 通常入力 | $2.00〜$3.00/M |
| キャッシュヒット | $0.50/M（75%オフ） |
| キャッシュ書き込み | 自動（追加料金なし） |

### 6.2 最適化手順

1. **各会話に一意のキャッシュキーを割り当て** — UUID またはアプリケーションセッションIDを `prompt_cache_key` に設定
2. **会話は追記専用** — 編集・削除・並び替え禁止
3. **静的コンテンツを先頭に** — システムプロンプト、few-shot例、参照ドキュメント
4. **`previous_response_id` で連鎖** — reasoning モデルの場合、暗号化推論結果をそのまま送り返す

### 6.3 実測インパクト

動的値をシステムプロンプトの先頭に置いた場合：

| 設定 | キャッシュヒット率 | コスト倍率 |
|------|-----------------|-----------|
| 適切なキャッシュ設定 | **87%** | 1.0×（基準） |
| 先頭にタイムスタンプ | 3% | **2.2〜2.9倍** |

**出典**: [Grok API Documentation](https://docs.grok.com)

---

## 7. 5AI 横断の共通最適化原則

### 原則1: 静的プレフィックスを先頭に固定する

**全AIで共通**。システムプロンプト、ツール定義、few-shot例は毎ターン同一の内容を同じ順序で送る。可変値（タイムスタンプ、ID、クエリ）は末尾に置く。

| やってはいけない | やるべき |
|----------------|---------|
| system_instruction に動的時間を埋め込む | 固定テンプレートを保持し、変数は末尾に |
| ツールリストを状況でトリミングする | 全ツールを送り `tool_choice` で制御 |
| モデルを途中で変更する | セッション開始時に固定 |

### 原則2: ボリュームを委譲し、難しさは委譲しない

委譲の経済性は **「親のコンテキストに載せるトークン量」vs「子の実行コスト」** で決まる。大量のログ処理や定型作業は安いモデルに委譲し、親のキャッシュを守る。

### 原則3: タスクを連続実行する

どのAIでも、**キャッシュTTL以内にタスクを完了させる** ことが最大の削減要因。Claude は1時間、Codex は30分、Gemini は最低5分、Grok は可変だが、いずれも「間を空けない」が基本。

### 原則4: キャッシュヒット率を監視する

- **Claude**: API レスポンスの `cache_read_input_tokens` を追跡
- **Codex**: キャッシュヒット率の実測ログ
- **Gemini**: `total_cached_tokens / total_input_tokens`
- **Grok**: キャッシュヒット率（APIレスポンスヘッダー）

### 原則5: 定期的に構成を見直す

各AIのキャッシュ料金・TTLは頻繁に更新される。2027年1月のGemini変更、Claudeの定期的な料金改定、OpenAIの新モデル投入を踏まえ、**四半期ごとの横断レビュー** を推奨。

---

## 8. 推奨構成（オージャスト向け）

オージャストの自動セッション運用において、以下の構成を推奨する：

| レイヤー | 使用AI | 理由 |
|---------|--------|------|
| メインセッション（親） | Claude Code | スタガリング＋委譲の仕組みが最も充実 |
| 定型調査・分類 | Gemini (implicit cache) | キャッシュオプトイン不要、95%オフ |
| コード実装 | Codex CLI | `prompt_cache_key` で並列キャッシュ共有 |
| 短文・定期確認 | Grok | スティッキールーティングでシンプル運用 |
| コスト監視基盤 | — | `cache_read_input_tokens` / `total_cached_tokens` を全AIで収集 |

### 期待効果

| 対策 | 期待削減率 | 根拠 |
|------|-----------|------|
| プレフィックス固定 + 連続実行 | 30〜50% | yossuli実測（7.5倍回避） |
| 委譲の経済性最適化 | 20〜40% | サブエージェント損益分岐分析 |
| 全AI横断のキャッシュ監視 | 10〜20%（追加） | ミスパターンの早期検出 |
| **合計（重複調整後）** | **40〜60%** | — |

---

## 9. 参照元一覧

- [Claude Code Prompt Caching Docs](https://code.claude.com/docs/en/prompt-caching)
- [Maximizing Value of Claude Code Sessions](https://claude.com/resources/articles/maximizing-the-value-of-your-claude-code-sessions)
- [Claude Code Prompt Cache Cost Analysis — yossuli](https://zenn.dev/studist/articles/claude-code-prompt-cache-cost-analysis)
- [OpenAI Prompt Caching Guide](https://developers.openai.com/api/docs/guides/prompt-caching)
- [Google AI Studio — Context Caching](https://aistudio.google.com/docs/caching)
- [Google Cloud — Context Caching Overview](https://docs.cloud.google.com/gemini/platform/models/capabilities/context-caching)
- [Grok API Documentation](https://docs.grok.com)
- [AI//COST: Parallel Agents Token Cost Analysis](https://aicost.tools/blog/parallel-agents-token-cost/)
- [Prompt Caching vs Model Routing — Gengis Birsen](https://gengisbirsen.com/prompt-caching-vs-model-routing/)