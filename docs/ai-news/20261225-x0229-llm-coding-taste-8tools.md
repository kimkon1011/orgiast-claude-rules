# AIニュース提案 [X-0229]: LLMコーディングにtasteを与える8ツール — デザイン入力をエージェントに渡す

**AIエージェントにデザインの「taste（感覚）」を与えるには、コード補助ツールやデザインリファレンスを直接プロンプトの入力として渡す。本稿では実践的な8ツールを紹介し、展示会ブース・イベントサイトのUI改善に応用する手順を定義する。**

観測日: 2026-12-25
出典:
- ThinkUI — https://thinkui.xyz
- Animatix — https://animatix.dev
- Taste Skill (Leonxlnx) — https://github.com/Leonxlnx
- Emil Design Engineering — https://github.com/emilkowalski
- UI Skills — https://github.com/ui-skills
- Vercel Web Design Guidelines — https://vercel.com/design
- Impeccable — https://impeccable.vercel.app
- Outclass — https://outclass.vercel.app

---

## 1. 概要: なぜ「taste」が不足するか

LLM（特にコード生成AI）は膨大な量のコードで学習しているため「動くコード」は書けるが、「美しい・使いやすいUI」を生み出すにはデザインの参照点が必要。理由は以下の3点:

1. **平均値への回帰**: 学習データの中央値に近いUIを出力するため、特徴のないデザインになる
2. **コンテキスト不足**: 「モダンでスタイリッシュに」だけでは具体性が足りず、品質が安定しない
3. **ドメイン知識の欠落**: 展示会ブースのLPは通常のWebサイトと目的・構成が異なる

対策として、AIエージェントに明示的な「デザイン入力（taste reference）」を与える。以下の8ツールはそのための実用的なリソースである。

---

## 2. 8ツール一覧

### 2.1 ThinkUI — UIコンポーネントの具体例集

- **URL**: https://thinkui.xyz
- **用途**: ボタン、フォーム、ナビゲーションなど、細かいUIパーツの具体的な実装例
- **使い方**: 「このボタンをThinkUIのスタイルで実装して」とプロンプトに含める
- **効果**: コンポーネント単位の一貫性が向上する

### 2.2 Animatix — アニメーションのリファレンス

- **URL**: https://animatix.dev
- **用途**: スクロールアニメーション、ページ遷移、ホバーエフェクトの実装例
- **使い方**: アニメーションの種類（フェード・スライド・パララックス）と実装コードを参照させる
- **効果**: 動きのあるUIでユーザーエンゲージメントが向上する

### 2.3 Taste Skill — デザイン感覚のLLM用スキル

- **URL**: https://github.com/Leonxlnx
- **用途**: LLMにデザインの判断基準を与えるカスタムスキル定義
- **使い方**: 余白・タイポグラフィ・カラーリングの判断ルールをシステムプロンプトに含める
- **効果**: 「なぜそのデザインが良いか」をLLMが説明できるようになる

### 2.4 Emil Design Engineering — 実践的なUIエンジニアリング

- **URL**: https://github.com/emilkowalski
- **用途**: 実務レベルのUIコンポーネント実装（アクセシビリティ・パフォーマンス考慮）
- **使い方**: 具体的な実装パターンをコード例として与える
- **効果**: 「見た目だけでなく、実装品質も高いUI」が生成される

### 2.5 UI Skills — UIパターン集

- **URL**: https://github.com/ui-skills
- **用途**: カードレイアウト、グリッドシステム、ヒーローセクションなどの一般的なUIパターン
- **使い方**: 実装したいパターン名を指定してコード生成させる
- **効果**: ゼロからデザインするより品質が安定する

### 2.6 Vercel Web Design Guidelines — プロダクションレベルのデザイン基準

- **URL**: https://vercel.com/design
- **用途**: カラーシステム、タイポグラフィ、スペーシング、コンポーネント設計の体系的なガイドライン
- **使い方**: 「Vercel Design Guidelinesに従ったデザインシステムで実装して」と指示
- **効果**: 大規模サイトでも一貫性が保たれる

### 2.7 Impeccable — 高品質なランディングページ集

- **URL**: https://impeccable.vercel.app
- **用途**: コンバージョンを意識したLPの構造・レイアウトの参考
- **使い方**: 特定の業種・目的のLPを参照させ、同様の構造で生成させる
- **効果**: LPのコンバージョン率が向上する

### 2.8 Outclass — 洗練されたUIパターン集

- **URL**: https://outclass.vercel.app
- **用途**: モダンで洗練されたUIの実装例（ダークモード対応、グラスモーフィズム等）
- **使い方**: 最新トレンドのUIパターンをプロンプトに含める
- **効果**: 時代遅れでない、現代的で競合と差別化されたデザインになる

---

## 3. プロンプト設計例

### 3.1 基本パターン

```text
あなたのデザイン参照点:
- ThinkUIのコンポーネントスタイルに従う
- Vercel Design Guidelinesのスペーシング・タイポグラフィを適用
- ImpeccableのLP構造を参考にセクション構成

実装するもの:
[具体的なページ・コンポーネントの説明]
```

### 3.2 展示会ブースLP向け

```text
デザイン参照:
- Outclass: モダンで没入感のあるUI
- Animatix: スクロールに応じたパララックス効果
- Taste Skill: 余白・コントラストの判断ルール

目的: 展示会ブースのランディングページ
ターゲット: 展示会出展を検討する企業のマーケティング担当者
優先: ①ブース実績の視認性 ②問い合わせ導線 ③モバイル対応
```

---

## 4. オージャスト適用

### 展示会ブースLP改善フロー

```
Step 1: 既存LPの課題抽出
  ├ AIに8ツールを参照させて現状分析
  └ 特にVercel GuidelinesとImpeccableを基準に評価

Step 2: 改善案の生成
  ├ ThinkUI + UI Skillsでコンポーネント単位の改善
  ├ Outclassでビジュアルトレンド反映
  └ Animatixで動きのある体験設計

Step 3: taste検証
  ├ Emil Design Engineeringの品質基準で実装チェック
  └ Taste Skillで一貫性・判断根拠を説明させる

Step 4: 実装・テスト
  └ 生成されたコードを実環境で確認
```

### 期待効果

| 指標 | 改善前 | 改善後（目標） |
|------|:-----:|:-------------:|
| LP離脱率 | 現状 | 20%減 |
| 問い合わせCVR | 現状 | 15%増 |
| デザイン修正回数 | 3〜5回 | 1〜2回 |
| 制作時間 | 2〜3日 | 半日〜1日 |

---

## 参考リンク

- [ThinkUI](https://thinkui.xyz)
- [Animatix](https://animatix.dev)
- [Taste Skill (Leonxlnx)](https://github.com/Leonxlnx)
- [Emil Design Engineering](https://github.com/emilkowalski)
- [UI Skills](https://github.com/ui-skills)
- [Vercel Web Design Guidelines](https://vercel.com/design)
- [Impeccable](https://impeccable.vercel.app)
- [Outclass](https://outclass.vercel.app)