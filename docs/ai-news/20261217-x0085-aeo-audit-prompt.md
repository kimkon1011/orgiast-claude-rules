# X-0085: AEO監査プロンプトでLLM最適化 — プロンプト1つでAI引用を増やすサイト診断

> 番号について: X-0085 は既に別内容で使用済みの可能性があるため確認したが、本稿は新規記事として重複無し。

## 概要

AEO（Answer Engine Optimization）は、ChatGPT・Gemini・Perplexity・Claude などのAIアシスタントに自社サイトを引用させるための最適化手法。本稿では、AEO監査を自動化するプロンプトを公開し、1回の実行で以下の項目をチェック・修正するワークフローを提供する。

鍵は「AIが回答の直接的なソースとして選ぶための条件」を満たすこと。GoogleのAI OverviewsやChatGPTのWeb検索では、従来のSEOと異なる引用ロジックが働くため、専用の監査手順が必要になる。

## AEO監査プロンプト（コピー用）

以下のプロンプトをコピーし、`Website` 欄に監査対象のURLを入れてChatGPT / Gemini / Claude に実行させる:

```
あなたはAEO（Answer Engine Optimization）監査スペシャリストです。以下のURLを分析し、(1)〜(6)の各項目をチェックして結果を報告してください。

## 監査対象URL
{監査したいURLをここに}

## チェック項目

### (1) robots.txt のAIクローラー許可確認
- 対象URLの robots.txt を取得し、以下のクローラーのアクセスが許可されているか確認:
  - ChatGPT: OAI-SearchBot, ChatGPT-User
  - Google AI Overviews: Google-Extended
  - Perplexity: PerplexityBot
  - Claude: Claude-Web
  - Gemini: Google-Extended（同上）
- 許可されていない場合、そのクローラー名と拒否パスを報告

### (2) 生HTML vs JavaScriptレンダリング依存
- ページの生HTMLソースを取得し、コンテンツが静的に存在するか確認
- 重要: タイトル・見出し・本文テキストがJavaScriptレンダリング後にしか現れない場合、AIクローラーは内容を認識できない
- 生HTMLからテキストを抽出し、JSレンダリング後の表示と比較
- 差異があれば「JS依存あり」と報告

### (3) JSON-LD構造化データの診断
- ページ内のJSON-LDを抽出し、以下の3種のスキーマがあるか確認:
  - Organization（組織情報: 名称・所在地・電話番号・URL）
  - FAQPage（FAQ: 質問と回答の構造化データ）
  - Product（該当する場合: サービス・製品の構造化データ）
- 不足しているスキーマを特定し、追加すべきプロパティをリストアップ

### (4) 直接回答（スニペット）の評価
- ページの先頭2〜4文を抽出し、AIが直接回答として引用できるかを評価
- 以下の基準で判定:
  - 具体的な事実・数値・日付が含まれているか
  - 曖昧な表現（「〜かもしれません」「〜と考えられます」）が最初に来ていないか
  - 主語と述語が明確で、質問への直接回答になっているか
- 改善が必要な場合、書き換え案を提示

### (5) 競合引用源の特定
- 同じトピック（例: 展示会ブース制作）でAIが引用している競合サイトを3〜5件リストアップ
- 各競合サイトの引用されやすい要因を分析:
  - 構造化データの有無
  - ページ先頭の直接回答の質
  - 被リンク・ドメインオーソリティ
  - コンテンツの網羅性

### (6) 改善提案の総合レポート
上記(1)〜(5)の結果をまとめ、優先順位順に改善アクションを提示:
1. 緊急（今すぐ直すべき項目）
2. 重要（今週中に直すべき項目）
3. 推奨（今月中に直すべき項目）

Markdown形式でレポートを出力してください。
```

## 各チェック項目の解説

### (1) robots.txt: AIクローラーのアクセス許可

AIの学習用クローラーと検索用クローラーは別物。例えば ChatGPT の学習は `GPTBot`、リアルタイム検索は `OAI-SearchBot` と `ChatGPT-User` が担当する。AEOでは検索用クローラーの許可が必須。

```
# 許可設定の例（過剰なブロックを避ける）
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Claude-Web
Allow: /
```

逆に、学習だけで検索をブロックしたい場合は:

```
User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /
```

### (2) 生HTML vs JS依存: AIクローラーはJSを実行しない

主要なAIクローラー（OAI-SearchBot, Google-Extended, PerplexityBot）は基本JavaScriptを実行しない。そのため、React/Vue の SPA や `display:none` で隠したコンテンツは認識されない。必ず curl または wget で取得した生HTMLにテキストが含まれていることを確認する。

### (3) JSON-LD: 構造化データが引用率を左右する

AIクローラーはJSON-LDを信頼性の高いデータソースとして扱う傾向がある。特に以下のスキーマが重要:

**Organization（全ページに推奨）:**
```json
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "株式会社オージャスト",
  "url": "https://orgiast.jp",
  "address": {
    "@type": "PostalAddress",
    "addressLocality": "東京都",
    "addressRegion": "千代田区"
  },
  "description": "展示会ブース制作・イベント企画のプロフェッショナル"
}
```

**FAQPage（Q&Aページやよくある質問に推奨）:**
```json
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [{
    "@type": "Question",
    "name": "展示会ブースの制作期間はどのくらいですか？",
    "acceptedAnswer": {
      "@type": "Answer",
      "text": "小規模ブース（9〜18小間）で2〜3週間、中規模（27〜54小間）で4〜6週間、大規模（72小間以上）で8〜12週間が目安です。"
    }
  }]
}
```

**Product（サービス・製品ページに推奨）:**
```json
{
  "@context": "https://schema.org",
  "@type": "Product",
  "name": "オーダーメイドブース制作",
  "description": "企画・設計から施工・撤去まで一貫対応の展示会ブース制作サービス",
  "offers": {
    "@type": "Offer",
    "price": "500000",
    "priceCurrency": "JPY"
  }
}
```

### (4) ページ先頭2〜4文: 直接回答のファーストインプレッション

AIが質問の回答を生成するとき、ページの冒頭部分を直接引用することが多い。この部分が曖昧だったり、ブランド名が無いと引用確率が下がる。

良い例（ブース施工事例ページ）:
> 株式会社オージャストは2026年1月、東京ビッグサイトで開催された「テクノロジー展示会2026」において、72小間の大型オーダーメイドブースを施工しました。ブースデザインは来場者動線を考慮した3面開放型で、中央に6m×3mのLEDビジョンを設置。商談スペースは12席、試乗体験エリアは80平方メートルを確保しました。

悪い例:
> 展示会ブースを制作しました。お客様のご要望に合わせてデザインしました。多くの来場者にお越しいただきました。

### (5) 競合引用源分析: なぜライバルが選ばれているか

AIが特定のサイトを頻繁に引用する理由は以下の4つに集約される:
1. **構造化データの充実度** — JSON-LDが正しく実装されている
2. **直接回答の明確さ** — ページ先頭で質問に答えている
3. **ドメインオーソリティ** — 被リンク数と業界内の認知度
4. **コンテンツの網羅性** — 1ページでトピックを完全にカバー

競合サイトを監査し、自社に不足している要素を特定する。

## 株式会社オージャストで試す手順

### 対象URL案
- ブース制作トップ: `https://orgiast.jp/booth`
- 施工事例一覧: `https://orgiast.jp/case-studies`
- イベント企画: `https://orgiast.jp/event`
- よくある質問: `https://orgiast.jp/faq`

### ステップ1: robots.txt 確認

```bash
curl -s https://orgiast.jp/robots.txt
```

OAI-SearchBot、Google-Extended、PerplexityBot、Claude-Web が許可（Allow）されているか確認。ブロックされていたら修正する。

### ステップ2: 生HTMLとJSレンダリングの比較

```bash
# 生HTML取得
curl -s https://orgiast.jp/booth | head -100
```

主要テキスト（タイトル・見出し・本文）が含まれていることを確認。`<noscript>` フォールバックがある場合はその内容がクロールされる。

### ステップ3: JSON-LD の追加

上記の Organization / FAQPage / Product 構造化データを各ページの `<head>` または `<body>` 末尾に追加する。Google リッチリザルトテストで検証する。

### ステップ4: 直接回答の最適化

各ページの先頭2〜4文を上記の「良い例」の形式に書き換える。具体的な数値（日付・サイズ・席数・面積）を含め、最初にブランド名を出す。

### ステップ5: 競合分析と改善策の選定

AEO監査プロンプトの結果を元に、直すべき項目を優先順位付けする。

### 期待効果
- Google AI Overviews で自社サイトが引用される確率が向上
- ChatGPT / Gemini / Perplexity の回答で自社サービス名が表示される
- 展示会ブース・イベント関連の質問でオージャストがファーストチョイスに
- 競合分析により、どの施策が最もリターンの大きいか把握できる

## 参考
- [OpenAI: OAI-SearchBot と GPTBot の違い](https://openai.com/robots.txt)
- [Google: AI Overviews と Google-Extended](https://developers.google.com/search/docs/crawling-indexing/overview-of-google-crawlers)
- [schema.org: Organization](https://schema.org/Organization)
- [schema.org: FAQPage](https://schema.org/FAQPage)
- [schema.org: Product](https://schema.org/Product)