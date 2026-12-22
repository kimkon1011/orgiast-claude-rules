# AIニュース提案 [X-0178]: 少数エージェント3層ルーティング — 4エージェントリレーでコスト最適化

> **提案:** 展示会ブース制作AIに4エージェントのリレーと3層モデルルーティングを導入し、単純テキストは安価モデル、複雑な提案は高性能モデルに振り分けてコストを最適化する。

観測日: 2026-12-23
出典:
- `tools/booth-agent-router.mjs` — 本実装
- `tools/cheap-ai-routing.json` — ルーティング設定
- X-0044: ブース仕様生成プロンプトキャッシュ — `docs/ai-news-x0044-booth-spec-cache.md`
- X-0025: プロンプトキャッシュ×安価ルーティング — `docs/ai-news-x0025-prompt-cache-cheap-routing.md`
- X-0216: モデルルーティングとプロンプトキャッシュの5戦略 — `docs/ai-news-x0216-model-routing-cache.md`

---

## 1. 提案の要旨

イベントブース制作のワークフローは、企画→デザイン検証→見積→提案統合という4段階の工程で構成される。各工程には単純なテキスト処理（キーワード抽出・定型応答）から複雑な提案生成まで幅広い難易度のタスクが含まれる。

本提案では**少数エージェント（4エージェント）と3層ルーティング**を組み合わせ、以下の最適化を実現する:

1. **Layer 1 - 複雑度分類器**: 入力タスクをキーワードベースで「simple」または「complex」に分類
2. **Layer 2 - 安価モデルルート**: simpleタスクをDeepSeek v4 Flash等の安価モデルへルーティング
3. **Layer 3 - 高性能モデルルート**: complexタスクをGemini/Fuwa(Claude)等の高性能モデルへルーティング

### 期待効果

| 指標 | 現状（全タスク高性能モデル） | 導入後（3層ルーティング） |
|------|---------------------------|------------------------|
| 単純タスクのコスト | 100%（Claude Opus等） | 10〜20%（DeepSeek Flash） |
| 複雑タスクの品質 | 維持 | 維持 |
| 全体コスト | 基準 | 推定40〜60%削減 |
| レイテンシ（単純タスク） | 3〜10秒 | 1〜3秒 |

---

## 2. アーキテクチャ

```
                     ┌──────────────────────┐
                     │     User Input        │
                     └──────────┬───────────┘
                                │
                     ┌──────────▼───────────┐
                     │  Layer 1:            │
                     │  Complexity          │
                     │  Classifier          │
                     │  (keyword-based)     │
                     └──────┬───────────────┘
                            │
              ┌─────────────┴─────────────┐
              │                           │
              ▼                           ▼
   ┌────────────────────┐    ┌────────────────────┐
   │  Layer 2:          │    │  Layer 3:          │
   │  Cheap Model       │    │  Expensive Model   │
   │  (DeepSeek Flash)  │    │  (Gemini / Fuwa)   │
   │  Cost: 1/5〜1/10   │    │  Cost: 1〜3x       │
   └─────────┬──────────┘    └─────────┬──────────┘
             │                         │
             └──────────┬──────────────┘
                        ▼
        ┌───────────────────────────────┐
        │  4-Agent Pipeline             │
        │                               │
        │  Agent 1: 企画 (Planning)     │
        │    ─ 要件分析・コンセプト立案  │
        │         │                     │
        │         ▼                     │
        │  Agent 2: デザイン検証        │
        │    ─ 実現性・デザイン検証     │
        │         │                     │
        │         ▼                     │
        │  Agent 3: 見積 (Estimation)   │
        │    ─ コスト積算・予算配分     │
        │         │                     │
        │         ▼                     │
        │  Agent 4: 提案統合 (Proposal) │
        │    ─ 最終提案書の作成         │
        └───────────────────────────────┘
                        │
                        ▼
              ┌────────────────────┐
              │   Final Output     │
              └────────────────────┘
```

### 2.1 3層ルーティングの詳細

**Layer 1: 複雑度分類器**
- キーワードベースの軽量分類（LLM呼び出し不要）
- simpleキーワード: 挨拶・感謝・確認・FAQ・キーワード抽出
- complexキーワード: 企画・提案・デザイン・見積・分析・戦略・最適化
- デフォルトはsimple（コスト優先）
- 最小文字数未満は強制simple

**Layer 2: 安価モデル（DeepSeek v4 Flash）**
- プロバイダ: OpenRouter経由DeepSeek
- コスト: 約$0.15/1M入力トークン
- 用途: 単純なテキスト生成・キーワード抽出・定型応答

**Layer 3: 高性能モデル（Gemini / Fuwa(Claude)）**
- プロバイダ: Gemini API / Fuwa(Claude Max)
- コスト: 約$0.50〜$3.00/1M入力トークン
- 用途: 複雑な提案生成・デザイン検証・見積書作成

### 2.2 4エージェントパイプライン

| Agent | ID | 役割 | 入力 | 出力 |
|-------|-----|------|------|------|
| 企画 | planning | 要件分析・コンセプト立案 | クライアント情報・イベント情報・予算 | 企画案（コンセプト・サイズ・設備・導線） |
| デザイン検証 | design_verify | 実現性・デザイン検証 | 企画案 | 検証結果（構造・グラフィック・映像・予算対比） |
| 見積 | estimate | コスト積算 | 企画案＋検証結果 | 見積書（費目別・合計・予算対比） |
| 提案統合 | proposal | 最終提案書作成 | 全エージェント出力 | 提案書（サマリー・コンセプト・レイアウト・見積・スケジュール） |

各エージェントは前段のエージェントの出力をコンテキストとして受け取り、段階的に情報を精緻化する。

---

## 3. 実装

### 3.1 ファイル構成

```
tools/
├── booth-agent-router.mjs      # メイン実装（3層ルーティング + 4エージェント）
├── booth-agent-router.test.mjs # テスト
└── cheap-ai-routing.json       # ルーティング設定（booth_* カテゴリ追加）

docs/
└── ai-news-x0178-few-agent-routing.md  # 本ドキュメント
```

### 3.2 CLI使用例

```bash
# 複雑度分類のみ確認
node tools/booth-agent-router.mjs --classify-only \
  --client "三共精機" --event "ものづくりワールド" --budget 300 --requirements "商談重視"

# ルーティング先確認
node tools/booth-agent-router.mjs --route-only \
  --client "三共精機" --event "ものづくりワールド"

# 4エージェントパイプライン実行（ドライラン）
node tools/booth-agent-router.mjs \
  --client "三共精機" --event "ものづくりワールド 2027" \
  --budget 300 --size "3x6" --requirements "商談重視・実機デモ" --dry-run

# JSON出力
node tools/booth-agent-router.mjs \
  --client "サンプル" --event "テスト展示会" \
  --budget 500 --size "6x6" --json
```

### 3.3 プログラムからの利用

```javascript
import { classifyComplexity, routeForComplexity, executeAgentPipeline } from './tools/booth-agent-router.mjs';

// 複雑度分類
const { level } = classifyComplexity('展示会ブースの企画提案');
console.log(level); // 'complex'

// ルーティング先取得
const route = routeForComplexity(level);
console.log(route.provider, route.model); // 'gemini', 'gemini-3.6-flash'

// パイプライン実行
const result = await executeAgentPipeline({
  client: '三共精機',
  event: 'ものづくりワールド 2027',
  budget: '300',
  size: '3x6',
  requirements: '商談重視・実機デモ',
});
```

---

## 4. 既存システムとの連携

### 4.1 cheap-ai-routing.json 連携

既存のルーティング設定に booth_* カテゴリを追加。各エージェントの役割に応じて適切なモデルを割り当て:

| カテゴリ | プライマリ | フォールバック | 用途 |
|---------|-----------|--------------|------|
| booth_planning | DeepSeek Flash | OpenRouter GPT | 企画・要件分析 |
| booth_design_verify | DeepSeek Flash | OpenRouter GPT | デザイン検証 |
| booth_estimate | Gemini 3.6 Flash | OpenRouter GPT | 見積・数値処理 |
| booth_proposal | Fuwa(Claude) | OpenRouter GPT | 最終提案 |

### 4.2 booth-conversation-ai 連携

ブース来場者管理アプリ（`apps/booth-conversation-ai`）の各APIルートから本ルーターを呼び出すことで、会話内容の複雑度に応じたモデルルーティングが可能:

- `/api/score` → リードスコアリング（キーワードベース、LLM不要）
- `/api/email` → メール生成（simple: DeepSeek、complex: Fuwa）
- `/api/agent-router` → 新規エンドポイント（本ルーターのAPI公開）

---

## 5. 今後の拡張

1. **実測フィードバックループ**: 各エージェントの出力品質をユーザーフィードバックで測定し、complexity分類の閾値を自動調整
2. **動的ルーティング**: モデル応答時間・成功率を監視し、レーン障害時に自動フォールバック
3. **キャッシュ統合**: X-0044のプロンプトキャッシュと組み合わせ、同じクライアントの再依頼時にキャッシュヒット
4. **マルチターン対応**: エージェント間のやり取りを複数ターン可能にし、より精緻な提案を生成

---

## 6. 結論

少数エージェント（4エージェント）と3層ルーティングの組み合わせにより、展示会ブース制作AIのコストを最適化できる。単純なテキスト処理は安価モデル（DeepSeek Flash）に、複雑な提案生成は高性能モデル（Gemini/Fuwa）に振り分けることで、品質を維持しながら全体コストを推定40〜60%削減する。

本実装は既存の`cheap-ai-routing.json`設定と`llm-ask.mjs`インフラを活用し、最小限の追加コードで運用可能。booth-conversation-aiアプリとの統合により、実運用での効果測定が可能。
