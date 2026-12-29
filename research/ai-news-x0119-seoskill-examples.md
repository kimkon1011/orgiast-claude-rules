# AIニュース提案 [X-0119]: AIエージェント向けSEO・AI検索最適化LP例ツール — seoskill.dev/examples

**「49の無料ページ例＋574の根拠付きノートを、MCPサーバーまたはCLI経由でAIエージェントから直接利用。Aleyda SolisのSEOFOMO Optimized Pagesを改変・再構成し、各セクションごとに何をすべきか・なぜか・その根拠（Google公式・法律・実践知）をAIが読み取れる形で提供する。」**

観測日: 2026-12-19
出典: https://seoskill.dev/examples（CC BY 4.0、Aleyda Solis / ORAINTI, S.L. の改変作品）

---

## 1. リソース概要

**seoskill.dev/examples** は、Aleyda Solis（Orainti / SEOFOMO）の **SEOFOMO Optimized Pages Examples** を改変・再構成した無料ツール。元の対話型アノテーションサイト（examples.seofomo.co）に加え、**AIエージェントがプログラムから利用できるMCPサーバーとCLI**を提供する点が最大の差別化要素。

### 数値
- **49ページ例**（6サイト種別）
- **574ノート**（各ページセクションの根拠付きアドバイス）
- **6情報源カテゴリ**: Google guidance（265）・Practice（212）・Law/regulation（46）・Mixed evidence（26）・Web standard（24）・Google requirement（1）

### 元リソース（X-0117）との違い

| 比較軸 | examples.seofomo.co（X-0117） | seoskill.dev/examples（X-0119） |
|--------|------------------------------|--------------------------------|
| アクセス方法 | Webブラウザのみ（対話型アノテーション） | Web + CLI + MCPサーバー |
| AIエージェント連携 | 手動でページを読んで指示 | MCP経由で直接データ取得可能 |
| ノートの編成 | ページ上のピンクラベルをクリック | セクション別にグループ化＋コード付き |
| アカウント | 不要 | CLIは不要、MCPは無料アカウントで可 |
| Search Console連携 | なし | あり（実際の検索クエリと比較） |
| プレビュー | 元のページデザイン | 再スタイル済みプレビュー |
| ライセンス | — | CC BY 4.0（明示） |

---

## 2. 3つの利用方法

### 2.1 Webインターフェース
https://seoskill.dev/examples をブラウザで開き、サイト種別→ページ種別を選択してプレビューとノートを確認。全画面表示やアウトライン・HTML/CSSの参照も可能。

### 2.2 CLI（アカウント不要）
Node.jsが入っていれば、以下の1コマンドでページのアウトラインを表示できる：

```bash
npx seo lint --example saas/pricing-page
```

末尾にノート番号を追加すると、その背後にあるアドバイスを読める：

```bash
npx seo lint --example saas/pricing-page #3
```

**アカウント不要**で利用可能。その他CLIコマンド：

| コマンド | 用途 | 要アカウント |
|---------|------|------------|
| `npx seo lint --example <type>` | ページアウトライン・ノート表示 | 不要 |
| `seo login` | Googleサインインでマシンリンク | 任意 |
| `seo skill install` | SEOスキルインストール | 任意 |
| `seo sites` | Search Consoleプロパティ一覧 | 要ログイン |
| `seo_next` | 次の推奨ステップ実行 | 要ログイン |
| `seo_submit` | URL送信（$0.10/URL） | 有料プラン |

### 2.3 MCPサーバー（無料アカウント）
`https://seoskill.dev/mcp` をリモートHTTP MCPサーバーとしてAIエージェントに追加する。設定手順：

1. `npm i -g seo` でCLIインストール
2. エージェントに `https://seoskill.dev/mcp` を「seoskill」という名前のリモートHTTP MCPとして追加
3. Googleアカウントで無料サインイン
4. `seo login` でマシンリンク
5. `seo skill install` でスキル導入
6. 接続確認後、`seo_next` でSearch Consoleデータ連携

**統合ガイド対応エージェント**: Claude Code, Codex, Cursor, その他全エージェント（https://seoskill.dev/integrations）

---

## 3. AIエージェントの情報取得フロー

AIエージェントは3段階でページ例を読み込む設計：

```
Step 1: アウトライン → セクション名のみ先に読み、不足を把握
        例: https://seoskill.dev/examples/v1/saas/pricing-page/outline.md

Step 2: セクション別アドバイス → 重要なセクションごとに「何をすべきか」「なぜか」「出典」を読む
        例: npx seo lint --example saas/pricing-page #3

Step 3: HTMLマークアップ → 1セクションまたは全体のマークアップを取得し、自社の情報で置き換え
        例: https://seoskill.dev/examples/v1/saas/pricing-page/layout.md
```

**「会話を埋め尽くさないよう少しずつ」** 渡す設計で、エージェントのコンテキスト制限を考慮している。

Search Console連携により、Googleで実際に聞かれている質問とページのカバレッジを比較し、不足しているセクションを特定することも可能（無料プランで利用可）。

---

## 4. 574ノートの情報源内訳

各ノートには出典が明示されており、エージェントはアドバイスの信頼性を判断できる：

| 情報源カテゴリ | ノート数 | 割合 | 説明 |
|--------------|---------|------|------|
| **Google guidance** | 265 | 46.2% | Google公式ガイドラインに基づくアドバイス |
| **Practice**（実践知） | 212 | 36.9% | 実務経験に基づくアドバイス |
| **Law or regulation** | 46 | 8.0% | 法律や規制に基づくアドバイス |
| **Mixed evidence** | 26 | 4.5% | 複数の根拠が混在 |
| **Web standard** | 24 | 4.2% | W3C等のウェブ標準に基づく |
| **Google requirement** | 1 | 0.2% | Googleの必須要件 |
| **合計** | **574** | **100%** | |

Google公式のガイダンスと実践知で全体の83%を占める。法律・規制に関するノート（8%）は、特定の業種（医療・金融・EU圏）のページに重要な影響を持つ。

---

## 5. 主要ページ種別（6サイト種別）

具体的な49例の完全な一覧はCLIの補完または元のSEOFOMOサイトで確認が必要だが、SaaS Pricing Pageの構成から推測されるパターン：

| カテゴリ | ページ種別（例） | URLパターン |
|---------|----------------|------------|
| 💻 SaaS | Pricing, Feature, Home, Case Study… | `saas/pricing-page` |
| 🛍️ Ecommerce | Product, Category, Checkout… | `ecommerce/product-page` |
| 📰 Publisher | Article, Author, Topic Hub… | `publisher/article-page` |
| その他3種別 | Marketplace, Accounting, Bakery | — |

**SaaS Pricing Pageの推奨セクション例**：
- 公開価格・条件をテキストで表示（AI Search / AI Agents向け）
- 機能比較表（AI Search）
- FAQ（AI Search / AI Agents）
- Plan名を説明的テキストで（SEO / AI Search）
- Product / SoftwareApplication 構造化データ（SEO / AI Search）
- マネーバック保証・トライアル情報（AI Search / AI Agents）

---

## 6. オージャストへの適用

### 6.1 展示会ブース制作のランディングページ最適化

X-0117（SEOFOMO Optimized Pages）の分析をベースに、X-0119では**AIエージェントが直接ツールから情報を取得してページ改善を行うワークフロー**が可能。

#### MCP経由の自動改善ループ（推奨）

```
1. AIエージェントが seoskill MCP に接続
2. `seo lint --example saas/pricing-page` 相当のクエリでブース制作の料金ページ例を取得
3. ノートを読み、不足セクションを特定（例：価格テキストなし・構造化データ欠如）
4. 自社のブース制作料金・事例情報でHTMLマークアップを生成
5. `seo_next` でSearch Consoleの実際のクエリデータと比較
6. カバレッジ不足を検出したら追加セクションを実装
```

#### 具体的な適用シナリオ

| シナリオ | 使用する例 | AIエージェントの作業 |
|---------|-----------|-------------------|
| ブース制作の料金ページ改善 | `saas/pricing-page` | 価格テーブルのテキスト化、構造化データ追加 |
| イベント集客LP作成 | `publisher/article-page` | イベント詳細・日時・場所のテキスト明示 |
| 事例ページ最適化 | `ecommerce/product-page` | 制作実績の数値テキスト化、alt属性改善 |
| サービス比較ページ | `saas/comparison-page` | ブース種類別の機能比較表をテキストで提供 |

#### 法律・規制ノートの活用（46ノート）

展示会ブース制作では、個人情報保護・契約条件・キャンセルポリシーの表記が必要。Law/regulationカテゴリのノートを参照し、法的に適切な表記をLPに含めることができる。

### 6.2 CLIを使ったクイックチェック（開発時）

```bash
# ブース制作の料金ページ案を、SaaS Pricing Pageの例と比較
npx seo lint --example saas/pricing-page

# 特定のノート（例：#12：構造化データ）のアドバイスを確認
npx seo lint --example saas/pricing-page #12
```

開発中のページを随時チェックできる。アカウント不要なので、複数メンバーでの利用も容易。

### 6.3 Search Connector連携によるデータドリブン改善

無料アカウントでSearch Consoleと連携することで：
- Googleで実際に検索されているクエリとページのカバレッジを比較
- 不足しているセクションを特定（「価格が知りたい」というクエリが多いのに価格テキストがない、等）
- 改善後の効果をSearch Consoleデータで測定

---

## 7. クレジット・課金

| 項目 | 内容 |
|------|------|
| 無料プラン | リサーチクレジット付与（`seo lint`、`seo_next` 等） |
| URL送信 | `seo_submit` は有料（$0.10/URL）、Bing IndexNowは無料 |
| 使用量通知 | 50%/80%/100%で通知 |
| 制限超過時 | 有料アクション停止、無料ツールは継続利用可能 |
| プラン変更 | ユーザーの明示的承認が必要（Stripeリンク） |

オージャストの利用では、無料プランのリサーチクレジットで十分カバーできる。URL送信機能は既存のIndexNowワークフローで代替可能。

---

## 8. まとめ

seoskill.dev/examples は、Aleyda SolisのSEOFOMO Optimized Pagesを**AIエージェントが直接利用できる形に再構成**したツール。従来のWebブラウザ経由の参照（X-0117）に加え、MCPサーバー・CLIという2つのプログラム的アクセス経路を提供する点が最大の価値。

オージャストでは、展示会ブース制作のLP改善やイベント集客ページの作成において、AIエージェントがこのツールから直接ページ例・ノート・HTMLマークアップを取得し、自社情報で置き換えるワークフローを構築できる。特にSearch Console連携によるデータドリブンな改善サイクルは、X-0117の静的参照から一歩進んだ運用を可能にする。
