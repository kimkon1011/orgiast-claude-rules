# 方法：LLMを使った750文字生成プロンプト

## 基本プロンプト

以下のプロンプトをLLM（ChatGPT / Claude / Gemini）に渡す:

```
Hey, this is my business profile, this is my website [自社サイトURL].
Can you look over it and write me a Google Business Profile description?

Requirements:
1. Maximum 750 characters (Japanese)
2. Include: location (city/area), specific services, unique strengths, target customers
3. Include numbers and concrete achievements
4. Natural language, not keyword stuffing
5. End with a call to action
6. Use full 750 characters
```

## 生成のコツ

- **サイト全体を読ませる**: トップ＋会社概要＋サービス＋実績ページ
- **既存GBPも読ませる**: 現在の説明文も一緒に渡すと改善点を踏まえた生成ができる
- **業界固有キーワードを事前に伝える**: 含めたいキーワードを追加指示
- **複数案生成させる**: 3〜5案生成して最も良いものを選ぶ
- **750文字に調整させる**: 「現在XX文字です。あとXX文字追加してください」と繰り返し調整
