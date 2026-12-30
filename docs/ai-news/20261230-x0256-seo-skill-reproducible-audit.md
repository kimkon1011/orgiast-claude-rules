# X-0256: seo-skill — 証拠ファイル＋スクリプト化スコア＋CIゲートでSEO監査を再現可能にする

> **観測日**: 2026-12-30
> **テーマ**: AI SEO監査の再現性問題を解決する「モデルにスコアを計算させない」設計 — 決定論的証拠収集層・スクリプト化評価ルーブリック・CIゲートの3層アーキテクチャ
> **出典**: [Making AI SEO Audits Reproducible: Evidence Files, a Scripted Score, and a CI Gate](https://dev.to/mario/making-ai-seo-audits-reproducible-evidence-files-a-scripted-score-and-a-ci-gate-3el5) — Mario (youssef-rnj), 2026-12

---

## 1. 概要

AIコーディングエージェント（Claude Code, Cursor, Copilot）に同じサイトを2回監査させると**異なるスコアが出る**。これはプロンプトのゆらぎ・モデルのバージョン差異・コンテキスト窓の状態によって、LLMが同じ入力から異なる数値を出力するためである。

Mario（youssef-rnj）が開発した **`seo-skill`** は、この再現性問題を **「モデルにスコアを計算させない」** という逆転の発想で解決する。3層アーキテクチャで監査を構造化し、決定論的部分とAIの判断部分を完全分離する。

**既存資料との関係**: 本稿は[X-0135](../ai-news-x0135-aeo-seo-ui-automation-repro.md)（AEO × SEO × UI Automation — 再現性監査の俯瞰）の**具体実装版**。X-0135がGribble・Rolepod-UIProof・agentmarkup/audit等のツール群を横断的に整理したのに対し、本稿は`seo-skill`1ツールの設計思想・内部構造・実サイトでの知見に焦点を当てる。

---

## 2. 問題: AI監査の再現性がない

| 問題 | 現象 | 影響 |
|------|------|------|
| プロンプトゆらぎ | 同じサイト・同じ指示でも毎回異なるスコア | 改善の効果が測れない |
| モデル依存 | Claude OpusとSonnetで判定が変わる | ツール変更時にベースラインが狂う |
| コンテキスト窓 | サイト規模によって評価範囲が変動 | 大サイトほどスコアが不安定 |
| ブラックボックス | なぜ減点されたかがトレース不能 | 修正指示が曖昧になる |

`seo-skill` の解決策: **「AIは証拠を読み説明するが、数値は一切計算しない」**。

---

## 3. 3層アーキテクチャ: Who Does What

### 3.1 証拠収集層（Node.js）

- 依存関係**ゼロ**（Node 18+ のみ）
- GET/HEADリクエストのみでサイトを取得
- 保存する情報:
  - ステータス行、リダイレクトチェーン、ヘッダー
  - `robots.txt`、`sitemap`
  - canonicalタグ、hreflang、JSON-LD
  - 各レスポンス本文の **SHA-256ハッシュ**
- 各チェックは以下の形式で出力:

```
FAIL  canonical    http://...   canonical http://... ≠ final URL
```

同時にJSONレコード（URL、詳細、信頼度、観測時刻）を`check.json`に保存。**3週間前の減点理由も追跡可能**。

### 3.2 スコアリング層（プレーンなバージョン管理コード）

同じ証拠ファイルを与えれば**常に同じスコア**が出る決定論的設計。AIは一切数値計算に関与しない。

### 3.3 エージェント層（SKILL.md）

Claude Code等が読むAgent Skills形式。以下の指示を含む:
- どのスクリプトを実行するか
- 出力の読み方
- やってはいけないこと（本番サイトを無断変更しない等）

---

## 4. 3段階の信頼度（Confidence Levels）

| 信頼度 | 意味 | 減点率 | 例 |
|--------|------|--------|-----|
| **Confirmed**（確定） | 確実に問題あり | 全ポイント減点 | 404リンク、noindexタグ |
| **Probable**（推定） | 確信が持てない | 半減点 | 「画像がCSSクラスでサイズ指定されている可能性」 |
| **Not verified**（未確認） | 確認できなかった | 減点なし | レート制限、robots.txt到達不能 |

### 偽陽性の検証とフィードバックループ

`FAIL?`（Probable）の結果を人手で確認した後、以下のコマンドで評決を記録:

```bash
npx -y seo-skill verdict <ID> <url> real|false-positive
```

このファイルを使ってスコアリングすると:
- 偽陽性 → 減点ゼロ
- 本当の欠陥 → Confirmedとして扱われる

ルールごとに**10件の評決が集まると**、そのルールのProbable減点率が**実測値に基づくものに変わる**。評決ファイルは各サイトのリポジトリに保存する。

---

## 5. 評価ルーブリックと減点テーブル

### 7カテゴリーと固定ウェイト

| カテゴリ | ウェイト |
|---------|---------|
| 技術（Technical） | 22 |
| コンテンツ（Content） | 23 |
| オンページ（On-page） | 20 |
| 構造化データ（Structured Data） | 10 |
| パフォーマンス（Performance） | 10 |
| AI検索対応（AI Search Readiness） | 10 |
| 画像（Images） | 5 |

### 減点テーブル

```js
export const DEDUCTION = { critical: 40, high: 15, medium: 7, low: 2 };
export const MULTIPLIER = { Confirmed: 1, Probable: 0.5 };
export const CAP = 49;
```

### 重要設計ポイント

**ラベル付け**: 各ルールに以下のラベルを付与し、ランキング要素と誤認されないようにする:

| ラベル | 意味 |
|--------|------|
| `indexing` | クローリング/インデックスに関する問題 |
| `display` | リッチリザルト表示に関する問題 |
| `signal` | 軽微なランキングシグナル |
| `ai-access` | AIクローラーのアクセスに関する問題 |
| `consistency` | 一貫性に関する問題 |
| `practice` | ランキング効果が文書化されていないベストプラクティス |

見出し順やタイトル長は`practice`と分類 — 「ランキング要素」と誤認されない。

**クリティカル上限**: 重要なページが`noindex`や他ホストへのcanonicalを持つ場合、スコア上限を**49**にキャップ。altテキストが完璧でも90点にはならない。

**欠損データの扱い**: 未測定のカテゴリはスコアから除外し、そのウェイトを測定済みカテゴリに分配。完全ダウンサイトは `"not scored: site not reachable"` として終了コード3でCIゲートを失敗させる。

---

## 6. CIゲート（GitHub Actions）

```yaml
- uses: youssef-rnj/seo-skill@v2.5.0
  with:
    url: https://staging.example.com/
    options: --hosts --links
    fail-on: new
```

### 失敗モード

| モード | 挙動 | 推奨用途 |
|--------|------|---------|
| `fail-on: new` | 新たに追加された問題のみ検知 | 初期導入（既存負債を無視） |
| `fail-on: worse` | 新しいfinding + 既存findingの拡散 | 品質維持フェーズ |
| `fail-on: all` | 全findingで失敗 | 厳格なCI/CD |

`fail-on: new`推奨 — 古いサイトには必ずSEO負債があるため。

### ベースライン管理の課題

`fail-on: new`には微妙な問題がある: 「Not verified（未確認）」だったURLが後日成功すると、既存の欠陥が「新規」として検出される。

対策: ベースラインに各チェックの**以前のステータス**を記録し、`not verified → FAIL`と`PASS → FAIL`を区別する。

### 期待値（Expect）設定

ステージング環境で意図的に`noindex`を設定しているなど、既知のfindingを`expect`オプションでリスト登録できる:

```bash
npx -y seo-skill audit https://staging.example.com/ --expect noindex,canonical-other
```

報告には残るがCIゲートは通過。本番ジョブでは登録しないため、本番でのnoindexは依然として失敗する。

---

## 7. 実サイトで判明した偽陽性（False Positives）と改善

フィクスチャサイトでは全テスト通過したが、実サイトで次々と発見:

| # | 問題 | 原因 | 改善 |
|---|------|------|------|
| 1 | レート制限が「ソフト404」と誤判定 | 制限されたサイトに`Retry-After`無視でアクセス | `Retry-After`を尊重しバックオフ |
| 2 | ShopifyスクリプトをWPMLと誤認 | `wpmLoader`スクリプト名 | WordPressサイトでのみプラグインマーカーをカウント |
| 3 | Sitemap URLの重複カウント | `https://example.com`と`https://example.com/` | URL正規化で解決 |
| 4 | JSON-LD参照未解決 | `@id`による参照（authorが別ブロックのPersonを指す等） | 参照解決ロジック追加 |
| 5 | robots.txtのテンプレート変数 | 未レンダリングの`site.url`変数 | TypeErrorではなく適切に報告 |
| 6 | 不正なURLで監査全体が停止 | 無効なcanonicalやhreflangリンク | 防御的パースで対応 |
| 7 | IPv6プライベートアドレスを検出漏れ | `[::ffff:a9fe:a9fe]`（169.254.169.254） | IPv6リテラルの事前展開 |

### コメントアウト対策

正規表現パース（依存関係ゼロのトレードオフ）では、`<!-- <meta name="robots" content="noindex"> -->`のようなコメントアウトされたタグがクリティカル判定を引き起こすリスクがある。

対策: 軽量な前処理としてHTMLコメントや`<script>`/`<style>`/`<template>`の中身を除去してからマッチング。DOMパーサーなしでも大半の偽陽性を回避できる。

---

## 8. テスト戦略

| 項目 | 内容 |
|------|------|
| ユニットテスト | 70の`node:test`テスト（Node 18/20/22/24 Linux + Node 22 Win/Mac） |
| フィクスチャサイト | チェックごとに1つの既知欠陥を持つローカルサイト |
| ベンチマーク | 5サイト（Next.js, WordPress+Yoast, Laravel, 静的HTML, Shopify風）× 18 seeded defects → 全18件検出・誤検出ゼロ |
| ドキュメントテスト | 全チェックIDがルーブリックに文書化されていることを確認 |

---

## 9. 制限事項

- HTMLは正規表現でパース（依存関係ゼロのトレードオフ、エッジケースあり）
- AIクローラーチェックはUser-Agentを変えるため、CDNレベルでのIPブロックを検出不可
- ランキングは一切測定しない（「スコアは内部監査指標」）

---

## 10. 使い方

```bash
# ローカルデモサイト（ネットワーク不要）
npx -y seo-skill demo

# Agent Skillsフォルダに追加
npx -y seo-skill install

# 実サイト監査
npx -y seo-skill audit https://your-site.com --links --format html --out-dir seo-report
```

---

## 11. オージャストへの示唆

### 現状の課題

1. **SEO監査がプロンプト依存**: 現状のSEO監査は手動またはプロンプト経由で、再現性がない
2. **CIゲート不在**: SEOスコアの回帰を検出する仕組みがない
3. **偽陽性のフィードバックループなし**: 誤検出を蓄積・学習する仕組みがない
4. **llms.txt検証未実施**: [X-0135](../ai-news-x0135-aeo-seo-ui-automation-repro.md)でも指摘済み

### 適用案

#### 案A: seo-skill の導入評価

- `npx -y seo-skill audit` で orgiast.jp と rebooth.co.jp のベースラインスコアを取得
- 結果を `seo/reports/` に保存し、週次GHAでスコア推移を追跡
- `fail-on: new` でCIゲート化

#### 案B: 評決フィードバックループの構築

- オージャストサイト特有の偽陽性パターンを蓄積
- 10件の評決が集まったルールから自動調整
- `seo-skill verdict` の評決ファイルを Git管理

#### 案C: 既存SEO監査への統合

- 現行の `review-seo` スキルや `seo/weekly-seo-improve.sh` に証拠ファイル収集層を追加
- AIにスコア計算させず、証拠の解釈だけを任せる設計に移行

### 定量目標

| 指標 | 現状 | 目標 | 手段 |
|------|------|------|------|
| SEOスコアの再現性 | プロンプト依存（±20点） | ±0点（決定論的） | seo-skill導入 |
| CIゲート | なし | mainマージ前に自動チェック | GHA + fail-on:new |
| 偽陽性フィードバック | なし | ルールごとに評決蓄積 | verdictファイル |
| 監査のトレーサビリティ | 「なぜこの点数か」不明 | SHA-256ハッシュ＋JSON証拠 | evidenceファイル |

---

## 12. 関連資産

| 資産 | 関係 |
|------|------|
| [X-0135 AEO × SEO × UI Automation](../ai-news-x0135-aeo-seo-ui-automation-repro.md) | 再現性監査の俯瞰（本稿は具体実装版） |
| [X-0019 AI SEOエージェント](../X-0019-ai-seo-agent-runbook.md) | AI SEOエージェントのランク改善 |
| [X-0052 AIクローラー最適化](../X-0052-ai-crawler-optimize-guide.md) | AIクローラー別コンテンツ最適化 |
| `seo/weekly-seo-improve.sh` | 現行の週次SEO改善スクリプト |
| `seo/export-search-console.mjs` | GSCデータエクスポート |
| `seo/seo-playbook.md` | SEO運用プレイブック |

## 13. 残TODO

- [ ] orgiast.jp + rebooth.co.jp で `npx -y seo-skill audit` を実行しベースライン取得
- [ ] 結果を `seo/reports/` に保存
- [ ] 評決フィードバックループの試験運用
- [ ] GHAでのCIゲート設計（`fail-on: new` 推奨）
- [ ] 既存 `review-seo` スキルとの統合判断

## 参考

- [seo-skill (npm)](https://www.npmjs.com/package/seo-skill)
- [youssef-rnj/seo-skill (GitHub)](https://github.com/youssef-rnj/seo-skill)
- [Agentic Engine Optimization (Addy Osmani)](https://addyosmani.com/blog/agentic-engine-optimization/)
- [X-0135 AEO × SEO × UI Automation](../ai-news-x0135-aeo-seo-ui-automation-repro.md)