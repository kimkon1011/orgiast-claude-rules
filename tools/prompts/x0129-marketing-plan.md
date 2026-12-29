# X-0129 マーケティングスキル分析用プロンプト

## 日本語版プロンプト（rebooth.co.jp向け）

以下のプロンプトをAIエージェントに与えて実行する:

```
あなたはエキスパートのマーケティングストラテジストです。
以下のウェブサイトを分析し、競合リサーチを行い、ポジショニングの弱点を特定し、
$0予算で実行可能な30日間のマーケティングプランを作成してください。

分析対象: https://rebooth.co.jp/
（株式会社オージャストの展示会用再利用可能ブース「Re:ブース」のサイト）

特に以下の点を重視:
1. 価格帯と価格公開の有無（競合と比較）
2. 初回出展者とリピーターの両方への訴求
3. ソーシャルプルーフ（顧客の声・実績）
4. 倉庫・保管能力の具体的な情報
5. AI検索/LLMOへの対応状況（構造化データ・FAQページ）
6. 比較クエリでの検索可視性
7. リード獲得の低摩擦経路の有無

出力形式:
- サイト分析サマリ（強み・弱み）
- 競合比較表（価格・サービス・倉庫・差別化要因）
- ポジショニング上の弱点（証拠つきで番号付き）
- 30日間$0予算マーケティングプラン（週単位、担当・時間見積・KPI付き）
```

## 英語版プロンプト（汎用）

```
Analyze my product (URL), research my competitors, identify weaknesses in
my positioning and create a 30-day marketing plan with a $0 budget.
```

URLを差し替えて任意のサイトに使用可能。

## スキル連携

```bash
# 競合分析
npx skills use coreyhaines31/marketingskills@competitors -- <URL>
npx skills use coreyhaines31/marketingskills@competitor-profiling -- <URL>

# マーケティングプラン生成（要約版）
npx skills use coreyhaines31/marketingskills@marketing-plan -- <URL>

# 製品マーケティング（ポジショニング分析）
npx skills use coreyhaines31/marketingskills@product-marketing -- <URL>
```

## 注意事項

- スキルは `npx skills add coreyhaines31/marketingskills -y --agent claude-code` でインストール済み
- 出力は日本語で得るためにはプロンプトを日本語にするか、英語出力を再翻訳（X-0123）にかける
- $0予算プランではAI活用（Claude Codeによる記事生成・構造化データ実装）を人的リソースの代替として計上する
- 競合情報は必ず公式サイトまたは信頼できる第三者比較記事から取得し、推測で書かない