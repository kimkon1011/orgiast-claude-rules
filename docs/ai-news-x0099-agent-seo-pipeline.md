# X-0099 キーワード1本から公開準備までのエージェントSEO

新規API契約を増やさず、手動SERP・Search Console・社内一次資料を入力にして、サービスページ1本の公開準備まで進めるローカル工程。CMS投入、gitコミット、公開は行わない。

## 実行順

1. 「展示会ブース 制作」などシードキーワードを1本決める。
2. 検索結果を同日に手動保存し、順位、URL、タイトル、見出し、本文語数、検索意図を JSON にする。検索ボリュームや難易度は、契約済みデータがなければ推測で埋めない。
3. GSCのクエリ・ページと、公開可能な実績写真、施工条件、納期資料を入力へ加える。
4. `--stage research` で共通見出し、平均分量、意図、要検証ギャップを集計する。
5. 人が「自社が上位と違う点」を `differentiation` に1行で記入する。未記入ならブリーフ段は停止する。
6. ブリーフを実績・異論・事例で埋め、下書きには既存の voice DNA または anti-slop 指示を別途与える。
7. 図QAと本文QAを別々に実施する。
8. メタタイトル、メタディスクリプション、内部リンク、FAQPage schema、スラッグを確認する。FAQ schema は画面に表示する本文と一致させる。

## 実行例

```powershell
node seo/x0099-agent-seo-pipeline.mjs --input outputs/X-0099/input.json --output outputs/X-0099/research.json --stage research
node seo/x0099-agent-seo-pipeline.mjs --input outputs/X-0099/input.json --output outputs/X-0099/brief.json --stage brief
```

入力の最小例:

```json
{
  "seedKeyword": "展示会ブース 制作",
  "measuredAt": "2026-12-04",
  "source": "manual-serp",
  "differentiation": "施工条件と納期を実績写真ごとに明示する",
  "serp": [
    {
      "rank": 1,
      "url": "https://example.com/page",
      "title": "検索結果の実タイトル",
      "headings": ["費用", "制作会社の選び方"],
      "wordCount": 2500,
      "intent": "比較"
    }
  ],
  "gsc": [],
  "internalEvidence": [],
  "gapsToVerify": []
}
```

## 完了判定

- SERPは取得日付きで、必須5項目が全件にある。
- 数値は出典付きで、推計は推計と明記する。
- 差別化の1行を人が決めている。
- 実績写真・施工条件・納期の事実を一次資料と照合している。
- 図QAと本文QAを別々に通している。
- メタ、内部リンク、FAQ schema、スラッグが揃っている。
- `publishAuthorized` は常に `false`。公開操作は別の承認済み作業として行う。
