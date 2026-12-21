# AIニュース提案 [X-0107]: Google Search Console × Claude Code でSEO改善ループを自動化 — 「直し方の明確さ」でLLM委任と人間判断を切り分ける設計

**GSCデータを起点に、Claude Code Action と GitHub Issues を組み合わせたSEO改善ループを構築。タイトル・メタディスクリプションの改善は自動実装まで、コンテンツ拡充は人間判断に留める「直し方の明確さによる線引き」が実践的な設計判断。実装中の3つの落とし穴（多重トリガー・DB差異・デプロイ盲点）と対策も共有。**

観測日: 2026-12-03
出典: Zenn — https://zenn.dev/shim_03248/articles/68f8848013bdce

---

## 1. 概要

個人開発のPHP技術者認定模擬試験サイトにおいて、Google Search Console（GSC）の検索パフォーマンスデータを週次で自動取得し、「タイトル・メタディスクリプションを直せばCTRが上がりそうなページ」は自動でGitHub Issueを作成してClaude Code Actionに実装させるループを構築した事例。人間はPRレビューだけで済むところまで無人化している。

一方、「検索結果2ページ目相当で1ページ目まであと一歩のページ」は、直し方が一意に決まらないため調査Issueの作成までに留め、実装するかどうかは人間が判断する構成としている。

**連携アーキテクチャ:**
- **データ取得:** GSC Search Analytics API（週次cron）
- **分析・Issue化:** Laravel カスタムコマンド（`gsc:fetch-metrics` → `gsc:report` → `gsc:create-issues`）
- **自動実装:** Claude Code Action（`.github/workflows/claude.yml`）
- **認証:** Google サービスアカウント（軽量 `google/auth` + Guzzle REST）

## 2. 設計判断：LLM委任と人間判断の線引き

この事例の核心は「直し方がどれだけ具体的に決まるか」でLLMへの自動実装委任と人間判断を切り分けた点にある。

| 種類 | 対象 | LLM委任範囲 | 理由 |
|------|------|-------------|------|
| **明確** | タイトル・メタディスクリプション改善 | 自動実装までOK | 「影響範囲が1ファイル・数行に閉じていて、悪い変更が入ってもPRレビューで容易に気づける」 |
| **曖昧** | コンテンツ拡充・内部リンク追加 | 人間判断必須 | 正確性や網羅性が問われ、LLMに丸投げすると「内容を水増ししたり既存の正確な情報と矛盾する記述を混ぜたりするリスク」 |

この線引き基準は「変更の影響範囲が狭く、レビューで容易に良否判断できるか」という形で他のドメインにも応用可能。

## 3. 実装手順

### Step 1: GSCデータの自動取得
```php
// サービスアカウント認証
$credentials = new ServiceAccountCredentials(
    'https://www.googleapis.com/auth/webmasters.readonly', $keyPath
);
$stack->push(new AuthTokenMiddleware($credentials));
$client = new Client(['handler' => $stack, 'auth' => 'google_auth']);
```

### Step 2: データ蓄積と分析
- `gsc:fetch-metrics`（週次）: Search Analytics API を `dimensions=['page','query']` で叩き、ページ×クエリ単位のデータを `search_console_metrics` テーブルにupsert
- `gsc:report`: 蓄積データから2種の候補を抽出
  - **低CTRページ**: 表示回数の割にCTRがサイト平均より低い
  - **順位ギャップページ**: 掲載順位11〜20位で表示回数が多い

### Step 3: 自動Issue化 → 自動実装
低CTR候補は `claude` ラベル付きでGitHub Issueを自動作成。Claude Code Actionが検知して自動実装・PR作成まで実行。

```php
$issueNumber = $client->createIssue(
    "[SEO自動検出] {$page->page} のタイトル・メタディスクリプション改善（CTR改善候補）",
    $body, // ページURL・表示回数・CTR・改善指示
    ['enhancement', 'claude', 'gsc-auto']
);
```

順位ギャップ候補は `claude` ラベルを付けず、調査情報のみをIssueにまとめる。人間が判断してから手動でラベルを追加する運用。

### Step 4: 重複防止
同じページが両方の候補になる場合に備え、重複防止用テーブルに `kind` 列（`low_ctr` / `position_gap`）を設け、それぞれ独立に一度だけIssue化される設計。

## 4. 実装中の落とし穴と対策

### ① GitHub Issueの多重トリガー
Claude Code Actionが同一issueに対して**3重起動**。原因は `claude` ラベル `labeled` イベント、本文 `@claude` の `opened` イベント、他workflowの `assigned` イベントの3経路が同時成立したため。

**対策**: 「ラベル付与と本文メンションはどちらか一方だけを使う」— 本文の `@claude` メンションを削除。

### ② SQLiteとMySQLの差異に起因するバグ
CTR計算で `SUM(clicks) / SUM(impressions)` と書いたところ、テスト環境のSQLiteでは整数除算で常に0に。本番MySQLでは問題なく動くため気づかず、テストでもCTRの出力内容を検証していなかったため見逃し。

**対策**: `SUM(clicks) * 1.0 / SUM(impressions)` に修正しCTR計算結果のアサーションテストを追加。重要集計ロジックはMySQL上でも確認する必要性。

### ③ デプロイパイプラインの盲点
`google/auth` をcomposer追加したが、デプロイ手順に `composer install` が含まれておらず、本番でクラス未検出エラー。

**対策**: デプロイワークフローに `composer install` 実行有無を選べるチェックボックスを追加（デフォルトON）。

## 5. 結果と評価

**実際の改善例**: CTR 0%（表示回数124件・クリック0件）のページが自動検出され、Claude Codeがtitleタグを以下のように改善：

- **変更前**: 「PHP8技術者認定初級試験とは？｜試験概要・受験料・出題範囲を解説」
- **変更後**: 「PHP8技術者認定初級試験とは？｜受験料12,000円・合格ライン70%を解説」

具体的な数字（受験料・合格ライン）をtitleに含める判断はClaude Code自身が行った。人間が行った作業はPRレビューのみ。

**現時点の限界**:
- 生成されたタイトルが実際にCTRを改善したかの検証仕組みは未実装（次週以降のGSCデータで事後的に分かる）
- 低CTR候補が「サイト平均CTR未満」の閾値で上限なしに全件Issue化される設計で、大規模サイトではPRレビュー負荷が急増するリスク

## 6. 既存ナレッジとの差別化

- **X-0056（Praxis routing+cache）** → ルーター最適化。X-0107 はGSC × Claude Code によるSEO自動化の実装パターンでドメインが異なる
- **X-0060（Claude 5レイヤー再現ワークフロー）** → モデル再現。X-0107 は実際のWebサービスでの自動化実践例
- **X-0067（KVキャッシュ翻訳）** → モデル間最適化。X-0107 はClaude Code Actionを実プロダクトの改善ループに組み込んだ具体事例
- **X-0074（ブラウザ操作→CLI切替）** → コスト最適化。X-0107 はSEOというビジネスKPIに直結する自動化の設計判断

## 7. 応用可能性

この「直し方の明確さによる線引き」の考え方はSEO以外のドメインにも応用可能：

1. **UI改善**: 色・フォントサイズ・余白の調整（明確）→ 自動、画面設計の変更（曖昧）→ 人間判断
2. **パフォーマンス最適化**: 画像圧縮・キャッシュ設定（明確）→ 自動、アーキテクチャ変更（曖昧）→ 人間判断
3. **アクセシビリティ**: alt属性・ARIAラベルの追加（明確）→ 自動、ナビゲーション構造の再設計（曖昧）→ 人間判断
4. **LLMO（LLM最適化）**: プロンプトの定型的な改善（明確）→ 自動、モデル選択・ルーティング設計（曖昧）→ 人間判断

「変更の影響範囲が狭く、レビューで容易に良否判断できるか」を基準にすることで、LLMの自動実装が有効な領域と人間の判断が必要な領域を体系的に切り分けられる。