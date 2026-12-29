# X-0192: GPTとDataForSEOでSEOキーワード選定自動化

> **観測日**: 2026-12-20
> **テーマ**: GPTとDataForSEOを組み合わせたSEOキーワード選定の完全自動化パイプライン（1回約75円・約10分）

---

## 1. 概要

SEOキーワード選定は従来、経験と勘に依存する手作業が多く、網羅性と効率に課題があった。本稿では**GPT（LLM）とDataForSEO（SEOデータAPI）を組み合わせ、キーワード選定から優先度付けまでを完全自動化**するパイプラインを提案する。

**自動化フロー（8ステップ）**:
1. GPTがURLから事業内容・ターゲット・対応エリアを把握
2. DataForSEOで検索ボリュームを調査し軸KWを決定
3. GPT×DataForSEOで競合特定し上位KWを収集
4. 関連KWとジャンル×サービス掛け合わせで拡張
5. Jevが1語ずつ顧客KWか購買段階かを判定
6. 低ボリューム除外・同義語統合
7. Search Consoleで自社順位照合・競合強度から勝算判定
8. GPTがテーマ分類・不足テーマ提案・クリック単価で優先度付け

**コスト**: 1回あたり約75円
**時間**: 約10分

**出典**:
- DataForSEO API ドキュメント（2026年12月時点）
- Google Search Console API
- [X-0191] Semrush LLMO 8施策
- [X-0194] SEOクリック減少に伴う戦略転換
- 投稿「GPTとDataForSEOでSEOキーワード選定自動化」

---

## 2. 問題: キーワード選定の非効率

### 2.1 従来の課題

| 課題 | 詳細 |
|------|------|
| 属人性 | 経験者の勘に依存し、再現性がない |
| 工数 | 1回のキーワード選定に数時間〜数日 |
| 網羅性 | 思い付きのキーワードに偏り、見落としが発生 |
| 更新頻度 | 手作業のため月1回程度しか見直せない |
| データ統合 | 検索ボリューム・競合・自社順位を別々に確認 |

---

## 3. 解決策: 8ステップ自動化パイプライン

### 3.1 パイプライン全体像

```
Step 1: 事業分析（GPT）
  URL → 事業内容・ターゲット・エリアを抽出
  ↓
Step 2: 軸KW決定（DataForSEO）
  検索ボリューム調査 → 軸KWを決定
  ↓
Step 3: 競合分析（GPT×DataForSEO）
  競合特定 → 競合の上位KWを収集
  ↓
Step 4: KW拡張（GPT）
  関連KW + ジャンル×サービス掛け合わせ
  ↓
Step 5: 意図分類（Jev）
  顧客KWか購買段階かを1語ずつ判定
  ↓
Step 6: フィルタリング（スクリプト）
  低ボリューム除外 + 同義語統合
  ↓
Step 7: 勝算判定（Search Console + DataForSEO）
  自社順位照合 + 競合強度から勝算判定
  ↓
Step 8: 優先度付け（GPT）
  テーマ分類 + 不足テーマ提案 + CPCで優先度
```

### 3.2 各ステップの詳細

#### Step 1: 事業分析（GPT）

```javascript
// 入力: サイトURL
// 出力: 事業内容・ターゲット・対応エリア
async function analyzeBusiness(url) {
  const prompt = `以下のURLから事業内容、ターゲット顧客、対応エリアを抽出してください。
  URL: ${url}
  フォーマット:
  - 事業内容: 
  - ターゲット:
  - 対応エリア:`;
  return await gptCall(prompt);
}
```

#### Step 2: 軸KW決定（DataForSEO）

DataForSEOの `keywords_data.google_ads.search_volume` API で軸KW候補の検索ボリュームを取得。

| API | 取得データ | コスト |
|-----|-----------|-------|
| search_volume | 月間検索数・CPC・競合度 | 約10円/リクエスト |

#### Step 3: 競合分析（GPT×DataForSEO）

DataForSEOで現在の上位表示サイトを取得し、GPTが競合を特定。さらにDataForSEOで競合の上位KWを収集。

#### Step 4: KW拡張（GPT）

```
入力KW: 「展示会ブース 制作」
拡張例:
  - 関連KW: 「イベントブース 設計」「出展ブース 施工」
  - ジャンル×サービス: 「展示会 装飾」「ブース レイアウト 設計」
  - エリア×サービス: 「東京 ブース制作」「大阪 展示会施工」
```

#### Step 5: 意図分類（Jev）

Jev（LLM）が各キーワードを以下の軸で1語ずつ分類:

| 分類 | 説明 | 例 |
|------|------|-----|
| 顧客KW | 実際に顧客が検索するKW | 「ブース制作 会社」 |
| 非顧客KW | 業界用語・専門KW | 「ブース モジュール 工法」 |
| 認知段階 | 情報収集中 | 「展示会 ブース 種類」 |
| 比較段階 | 業者比較中 | 「ブース制作 費用 相場」 |
| 決定段階 | 発注直前 | 「ブース制作 見積もり」 |

#### Step 6: フィルタリング

```javascript
// 低ボリューム除外: 月間100検索未満は除外
// 同義語統合: 「ブース制作」「ブース製作」「ブース施工」→「ブース制作」
function filterKeywords(keywords) {
  return keywords
    .filter(kw => kw.volume >= 100)
    .reduce(mergeSynonyms, []);
}
```

#### Step 7: 勝算判定

Search Consoleの自社順位データとDataForSEOの競合強度データを組み合わせ、KWごとの勝算をスコア化。

| スコア | 判定 | 基準 |
|--------|------|------|
| 3 | 高勝算 | 自社10位以内 + 競合弱 |
| 2 | 中勝算 | 自社20位以内 + 競合中 |
| 1 | 低勝算 | 自社30位以内 + 競合強 |
| 0 | 困難 | 自社圏外 + 競合強 |

#### Step 8: 優先度付け（GPT）

GPTが以下の観点で最終的な優先度を決定:

1. **テーマ分類** — KWをテーマ別にグループ化
2. **不足テーマ提案** — カバーできていないテーマを発見
3. **CPC優先度** — クリック単価が高いKWを優先

### 3.3 コスト試算

| 項目 | 単価 | 回数 | 小計 |
|------|------|------|------|
| GPT API | 約0.5円/回 | 30回 | 約15円 |
| DataForSEO | 約10円/API | 5回 | 約50円 |
| Jev | 約0.2円/回 | 50回 | 約10円 |
| **合計** | | | **約75円** |

---

## 4. 実装イメージ

```javascript
// メインパイプライン
async function keywordPipeline(url) {
  const business = await analyzeBusiness(url);           // Step 1
  const seedKws = await getSeedKeywords(business);        // Step 2
  const competitors = await findCompetitors(seedKws);     // Step 3
  const expanded = await expandKeywords(seedKws, business);// Step 4
  const classified = await classifyIntent(expanded);      // Step 5
  const filtered = filterKeywords(classified);            // Step 6
  const scored = await assessWinnability(filtered, url);  // Step 7
  const prioritized = await prioritize(scored);           // Step 8
  return prioritized;
}

const result = await keywordPipeline('https://orgiast.jp');
console.log(result); // 優先度順のキーワード一覧
```

---

## 5. オージャスト適用: 展示会ブースKW選定自動化

### 5.1 適用フロー

1. オージャストサイトURL（https://orgiast.jp）を入力
2. GPTが「展示会ブース制作・イベント企画・施工」を事業内容として抽出
3. DataForSEOで軸KW「展示会ブース 制作」「イベントブース 設計」の検索ボリューム確認
4. 競合分析で同業他社の上位KWを収集
5. ジャンル（展示会/イベント/商談会）× サービス（設計/施工/装飾）で拡張
6. Jevで購買段階を分類
7. Search Consoleで自社順位を照合
8. GPTがテーマ分類・優先度付け

### 5.2 期待効果

| 指標 | 従来 | 自動化後 |
|------|------|---------|
| 1回あたり時間 | 2〜4時間 | 約10分 |
| 費用 | 無形（人件費） | 約75円 |
| 更新頻度 | 月1回 | 週1回可能 |
| KW網羅率 | 50〜100件 | 500〜1000件 |
| 精度 | 個人の勘依存 | データ＋AI判定 |

---

## 6. 関連提案

- [X-0191] Semrush LLMO 8施策（AI検索最適化のフレームワーク）
- [X-0193] AI検索最適化オープンソーススキル（AEO監視）
- [X-0194] SEOクリック減少に伴う戦略転換（戦略転換の文脈）
- [X-0195] ワークフロー用7無料GitHubリポジトリ（自動化基盤）

---

## 7. まとめ

GPTとDataForSEOを組み合わせたSEOキーワード選定自動化は、**8ステップのパイプラインで約75円・約10分**で完了する:

1. **事業分析** → GPTがURLから事業内容を抽出
2. **軸KW決定** → DataForSEOで検索ボリューム確認
3. **競合分析** → 競合の上位KWを収集
4. **KW拡張** → 関連KW・掛け合わせで網羅
5. **意図分類** → Jevが購買段階を判定
6. **フィルタリング** → 低ボリューム除外・統合
7. **勝算判定** → Search Console＋競合強度
8. **優先度付け** → CPC・テーマ分類で最終決定

株式会社オージャストでは自社サイトURLを入力し、展示会ブース・イベント制作KWを同様の役割分担で自動化する。**低コスト・高頻度でのキーワード選定更新**により、SEO戦略の機動性を大幅に向上させる。