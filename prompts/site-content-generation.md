# サイトコンテンツ生成プロンプト標準（X-0126）

オージャストのブース説明とイベント案内は、次のCLIでプロンプトを生成する。役割、出力形式、確認手順はツール側で固定されるため、案件ごとに書き直さない。

```powershell
node tools/site-content-prompt.mjs booth-description input.json
node tools/site-content-prompt.mjs event-guide input.json
```

`input.json` は次の4項目を必須とする。

```json
{
  "title": "Re:ブースの説明",
  "audience": "展示会への出展を検討している企業担当者",
  "facts": [
    "サービス名: Re:ブース",
    "運営会社: 株式会社オージャスト"
  ],
  "callToAction": "無料相談へ案内する"
}
```

- `facts` には確認済みの事実だけを入れる。未確認の価格・実績・日付は入れない。
- 生成されたプロンプトを任意のLLMへ渡す。CLI自体はLLM APIや検索APIを呼ばない。
- 原稿の公開・外部送信はこのツールの対象外。
