# 今すぐ始める3ステップ

Better Designスキルを導入し、AIサイトのデザインワークフローを再現するために、今日からできる3つのアクションを紹介する。

## ステップ1：Better Designスキルをインストールする

```bash
npx skills add Moddingflow/better-design --skill better-design
```

このコマンドで、Claude CodeにBetter Designスキルがインストールされる。インストール後は、以下のように呼び出す：

```
/Skill better-design
```

またはプロジェクトの指示として、Claude Codeに直接依頼する：

```
Use Better Design to redesign my SaaS dashboard. Keep the existing backend and functionality, create a distinctive visual identity, improve the navigation and data visualizations, make every control functional, and verify the result on mobile and desktop.
```

## ステップ2：最初の1画面に適用する

いきなり全ページを対象にせず、まずは1つの画面（トップページやサービス詳細ページ）に適用する。

手順：
1. 既存のCSSトークンを確認する
2. 訪問者のジョブを1行で書く
3. 方向性をディールする（ユーザーが指定しなければ必ず抽選）
4. DESIGN.mdを作成しトークンを書き込む
5. モーションを含めて実装する
6. レンダリング結果を計測検証する
7. 何が確認できて何ができなかったかを報告する

## ステップ3：DESIGN.mdを資産として育てる

Better Designの真価は、**1回のデザインで終わらない**ことにある。DESIGN.mdをプロジェクトに置くことで：

- 次回以降のAI生成が同じトークンを継承する
- 複数ページ間で一貫性が保たれる
- チームメンバー間でデザイン意図が共有される
- 「前回と違うデザインになった」を防げる

DESIGN.mdはテンプレートから作成できる：

```bash
# DESIGN.md のひな型は assets/DESIGN.template.md
# ハウススタイル適用時は assets/DESIGN.house-style.md
```

## まとめ

Better Designスキルが解決すること：

| 問題 | 解決策 |
|------|--------|
| 毎回同じテンプレートデザイン | 方向性ディールで毎回異なる選択 |
| 既存デザインシステムの無視 | DESIGN.md＋コードトークンの検査 |
| モーションが後付け | 実装と同時に組み込む |
| 検証不足 | 実レンダリングの計測検証 |
| 報告の不透明さ | 未検証部分を正直に明記 |

AIサイトのデザインを「どのAIでも同じ顔」から脱却させ、ブランドの個性を正しく表現するために、まずは1画面からBetter Designを試してほしい。
