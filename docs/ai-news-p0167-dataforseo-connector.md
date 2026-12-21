# AIニュース提案 [X-0167]: Claude/ChatGPTマーケティング自動化の6コネクタ — DataForSEOキーワードリサーチ

**目的**: DataForSEO APIをClaude/ChatGPTに接続し、展示会ブース関連キーワードの調査・分析を自動化する。出典数値：1,000 keywords about 9 cents。

観測日: 2026-12-17
出典: DataForSEO公式ドキュメント / 既存のai-citation-audit.mjs (X-0102) / プロンプトキャッシュ節約ツール (X-0168)

---

## 1. 背景

### 1.1 6コネクタ概要

| # | ツール | 役割 | コスト目安 | 実装状況 |
|---|--------|------|-----------|---------|
| 1 | **DataForSEO** | キーワード調査・ランキング確認 | 1,000KW約9セント | ✅ 本PR |
| 2 | Klint AI | バイラル動画特定・文字起こし | 週次自動実行 | 未着手 |
| 3 | Exa | ポッドキャスト発掘・引用 | 検索API課金 | 未着手 |
| 4 | FFmpeg | AI動画編集・変換 | 無料（OSS） | 未着手 |
| 5 | HyperFrames | モーショングラフィック生成 | 従量課金 | 未着手 |
| 6 | Blotato | SNS自動投稿・コメント管理 | 月額サブスク | 未着手 |

本実装ではDataForSEOを最初のコネクタとして構築する。

### 1.2 DataForSEOの特長

- **1000キーワード約9セント**: 業界最安値クラスのキーワード調査API
- **Google SERPデータ直接取得**: AIに実際のGoogle検索データを与えられる
- **日本のロケーション対応**: `location_name: 'Japan'` / `language_name: 'Japanese'` で日本市場のデータ取得
- **検索ボリューム・CPC・競合度**: 主要指標を1APIでカバー
- **キーワードサジェスト**: 関連キーワードの自動拡張

### 1.3 既存の関連ツール

| ツール | 役割 | 差分 |
|--------|------|------|
| `ai-citation-audit.mjs` (X-0102) | AI引用監査 | 事後分析、キーワード調査機能なし |
| `ai-advisory-service.mjs` | AIアドバイザリー | 汎用相談、DataForSEO連携なし |
| `x0167-dataforseo-connector.mjs` **(本提案)** | DataForSEO連携キーワードリサーチ | API直接接続＋展示会キーワード事前定義 |

---

## 2. 設計

### 2.1 アーキテクチャ

```
ユーザー (Claude/ChatGPT)
    │
    ├── CLI呼び出し: node tools/x0167-dataforseo-connector.mjs <keyword>
    │
    ├── モード
    │     ├── 単一キーワード調査
    │     ├── 展示会キーワード一括調査 (--expo-keywords)
    │     ├── キーワードサジェスト (--suggest)
    │     └── モックモード (--mock / DATAFORSEO_MOCK=1)
    │
    ├── DataForSEO API
    │     ├── POST /v3/keywords_data/google/search_volume/live
    │     └── POST /v3/keywords_data/google/keywords_for_keywords/live
    │
    └── 出力
          ├── Markdown (標準: 人間可読)
          └── JSON (--json: プログラム処理用)
```

### 2.2 モジュール構成

| 関数 | 役割 |
|------|------|
| `getSearchVolume(keywords, mock)` | キーワード配列の検索ボリューム・CPC・競合度を取得 |
| `getSuggestions(keyword, mock)` | ベースキーワードから関連サジェストを取得 |
| `describeCompetition(score)` | 競合度(0-1)を日本語ラベルに変換 |
| `describeVolume(volume)` | 検索ボリュームを需要レベルに変換 |
| `estimateCost(keywordCount)` | DataForSEO料金に基づくコスト見積 |
| `formatMarkdown(data, costInfo)` | 結果をMarkdown表に整形 |
| `formatJSON(data, costInfo)` | 結果をJSONに整形 |

### 2.3 展示会キーワードセット

20の事前定義キーワード (`EXPO_KEYWORDS`) を内蔵:
- 展示会ブース制作・デザイン・施工
- 会場別 (東京ビッグサイト、幕張メッセ)
- 目的別 (集客、プロモーション、成功事例)
- 設備別 (照明、レイアウト、グラフィック)

---

## 3. コスト分析

### 3.1 DataForSEO API料金

| 調査規模 | キーワード数 | コスト (USD) | コスト (JPY, ¥150) |
|----------|------------|-------------|-------------------|
| 単一KW | 1 | $0.00009 | ¥0.014 |
| 展示会セット | 20 | $0.0018 | ¥0.27 |
| 中規模調査 | 100 | $0.009 | ¥1.35 |
| 大規模調査 | 1,000 | $0.09 | ¥13.50 |
| 月間10万KW | 100,000 | $9.00 | ¥1,350 |

**出典**: 1,000 keywords about 9 cents (DataForSEO公式)

### 3.2 Claude Code使用量との比較

| 項目 | コスト |
|------|--------|
| DataForSEO 1000KW調査 | ¥13.50 |
| Claude Opus 5.5 1往復 (10Kトークン) | ~¥23 |
| Claude Opus 5.5 1往復 (100Kトークン) | ~¥75 |

DataForSEO調査コストはClaudeの1往復より安く、AIに実際の検索データを与えられる。

---

## 4. 使い方

### 4.1 環境設定

```bash
# DataForSEO API 認証情報 (必須)
export DATAFORSEO_LOGIN="your-email@example.com"
export DATAFORSEO_PASSWORD="your-password"

# モックモード (テスト/デモ時)
export DATAFORSEO_MOCK=1
```

### 4.2 CLI

```bash
# 展示会キーワード一括調査
node tools/x0167-dataforseo-connector.mjs --expo-keywords

# 特定キーワード調査
node tools/x0167-dataforseo-connector.mjs "展示会 ブース 制作" "イベント ブース デザイン"

# キーワードサジェスト取得
node tools/x0167-dataforseo-connector.mjs --suggest "展示会 ブース"

# JSON出力
node tools/x0167-dataforseo-connector.mjs --json --expo-keywords

# モックモード (API不要)
node tools/x0167-dataforseo-connector.mjs --mock --expo-keywords
```

### 4.3 Claude Codeとの連携

```bash
# Claude Code内でDataForSEO調査結果を取得し、コンテンツ生成に活用
node tools/x0167-dataforseo-connector.mjs --json --expo-keywords | \
  node -e "
    const data = JSON.parse(require('fs').readFileSync('/dev/stdin','utf8'));
    // 高需要＋低競合キーワードを抽出してブログ記事生成
    const targets = data.keywords.filter(k => k.search_volume >= 500 && k.competition < 0.6);
    console.log('優先キーワード一覧:', targets.map(k => k.keyword));
  "
```

---

## 5. 検証計画

### 5.1 単体テスト (36 tests)

| カテゴリ | テスト数 | 内容 |
|----------|---------|------|
| describeCompetition | 5 | 競合度ラベルの境界値 |
| describeVolume | 6 | 需要レベルの境界値 |
| estimateCost | 5 | コスト計算の正確性 |
| getSearchVolume (mock) | 4 | モックデータ取得 |
| getSuggestions (mock) | 2 | サジェスト取得 |
| EXPO_KEYWORDS | 2 | 事前定義セットの完全性 |
| MOCK_SEARCH_VOLUME | 2 | モックデータ構造 |
| formatMarkdown | 4 | Markdown整形 |
| formatJSON | 3 | JSON整形 |
| CLI integration | 4 | CLI実行 (子プロセス) |

### 5.2 実機検証 (DataForSEO API有効時)

1. 認証情報設定後、単一キーワード調査が動作する
2. 展示会キーワード一括調査がエラーなく完了する
3. サジェスト取得が正しい形式で返る
4. JSON出力がパース可能である
5. コスト見積が実際のAPI利用料金と整合する

### 5.3 検証結果

```
▶ node --test tools/x0167-dataforseo-connector.test.mjs
# tests 36
# pass 36
# fail 0
✅ 全テスト通過
```

---

## 6. 今後の拡張

| フェーズ | 内容 | 優先度 |
|----------|------|--------|
| 1 | DataForSEOコネクタ (本実装) | ✅ 完了 |
| 2 | 調査結果→ブログ記事生成パイプライン | 次週 |
| 3 | Klint AI連携 (展示会動画分析) | 未定 |
| 4 | Exa連携 (展示会ポッドキャスト発掘) | 未定 |
| 5 | 定期実行＋結果キャッシュ (X-0168連携) | 次週 |
| 6 | AI引用最適化スコアリング (X-0102連携) | 次週 |

### 既存との連携
- **X-0102 (AEO監査)**: DataForSEOのキーワードデータをAEO監査のインプットに活用
- **X-0103 (AEO可視性確認)**: 調査したKWのAI引用状況を確認
- **X-0168 (プロンプトキャッシュ)**: 定期実行時のプロンプト構造最適化
