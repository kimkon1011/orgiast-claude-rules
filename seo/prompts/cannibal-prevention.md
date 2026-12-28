# X-0091 カニバリ予防プロンプトと機械判定

## 提案の原文

> You are an SEO writer. Write one article on [TOPIC] for [DOMAIN], using the attached GSC export to plan internal links. STEP 1 – READ THE GSC DATA BEFORE WRITING - Normalize URLs. Cannibalization check: if an existing page already gets impressions for this topic's main queries, especially in positions 1-30, STOP and recommend a refresh.

## 決定的な実行手順

判定にLLMは使わない。原文のSTOPは「既存ページの検索露出があるので新規執筆を止める」という執筆ゲート。複数URLの競合を意味するカニバリ検出とは分ける。

1. GSCの実在siteUrlをsites一覧から特定し、dimensionsをqueryとpageにして対象期間の確定データを取得する。rowLimitは25000、startRowを進めて空または上限未満の応答まで取得する。重なりのあるドメインプロパティとURLプレフィックスを同時に足さず、ドメインごとに採用プロパティを決めて記録する。取得失敗は取得不可として保存する。APIも内部制限により全行を返す保証はない（[Google公式仕様](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)）。
2. 行には実測のquery、page、clicks、impressions、positionを保持し、metaに期間・取得時刻・データ源・範囲を保存する。ページ合計に架空クエリを付けない。期間違い・資料抜粋を今回の完全エクスポートと扱わない。
3. https化・www統一・末尾スラッシュ除去・クエリ文字列とフラグメント除去を行う。パスはセグメント単位でdecodeURIComponent後にencodeURIComponentを適用し、予約文字を含む境界を崩さず表記を揃える。無効なURLやエンコードは推測で修復せず保留する。手動リダイレクト追跡で確認した恒久転送先へ寄せ、元URLとの対応を保存する。
4. 既存CLIを使い、空白差を吸収した主クエリの全語包含で候補を抽出する。順位は表示回数で加重する。既存のURL正規化だけではパーセント表記と実HTTP転送が処理されないため、入力作成時に前処理する。

```powershell
node tools/gsc-preflight.mjs --input C:/Users/USER/gb-reports/x0091-gsc-cannibal/preflight-input.json --query "展示会ブース 制作" --query "展示会ブース 費用" --query "ブース 制作 会社" --query "展示会 ブース デザイン" --query "展示会 装飾" --query "ブース 施工" --json
```

5. CLIのJSONを `preflight.json` に保存する。ページ表示が10以上かつ平均順位1〜30ならREWRITEをSTOPへ対応付ける。同じ主クエリで該当する独立URLが2つ以上ならカニバリ。判定は丸め前の順位で行う。CLIのpagesは丸め済みのため、境界付近は入力行から同じ語単位一致・表示加重で再計算する。
6. API失敗・部分データ・表示下限未満は保留にする。部分資料でCLIがNEW_OKを返しても新規記事の許可にしない。STOPを支持する既存記事の証拠は利用できるが、「カニバリなし」は主張しない。今回の代替実験の最終判断は `analysis.json` に保存してCLI出力と区別した。
7. STOPなら新規記事を書かずrefresh対象・改善内容を記録する。内部リンクは `anchor | target URL | GSC evidence` の表にし、anchorは実ページtitle、targetはGSCに実在するURL、evidenceはクエリ・表示・順位・期間・出典を記す。query未取得ならその旨を明記し、ページ合計と区別する。実装時は自己リンクと転送URLを除く。
8. 実測値を保存した原本と再集計結果で照合し、取得不可をゼロで補わない。機械テストは `node --test tools/gsc-preflight.test.mjs`。文書検査は `git diff --check`。

## 今回の適用結果

[実験結果](../data/x0091/experiment-result.md)は代替データによるSTOP。今回指定期間のquery粒度は未取得で、カニバリは未確定。完全取得前に新規記事を許可しない運用を採用する。LLM/API連携や自動フォールバックは追加しない。
