# AIニュース提案 [X-0150]: LLMOプロンプト選定・充足条件追跡・週次計測

> **注意**: 番号 X-0150 は `analysis/x0150-vram-cache-local-inference.md`（VRAMキャッシュ）と `docs/ai-news-x0150-codex-90min-timeboxed-delegation.md`（90分刻み委譲）でも使われている。本提案は `~/.claude/next-session.md` の X-0150 行「LLMOは狙うプロンプト選定から」に対応するもので、ファイル名 slug で区別する。

## 1. 提案の要旨

| 項目 | 方針 |
|---|---|
| 指名プロンプト | 現在の露出を守り、誤情報・未掲載を解消する（defend） |
| 一般プロンプト | 新規の引用・言及獲得を攻める（attack） |
| 着手順 | 競合が薄く施策を集中しやすい small から始める |
| 充足管理 | おすすめ記事、自社の選定条件、施工事例、口コミの4条件 |
| 計測 | Ahrefs CSVを週1回、dry-run確認後に台帳へ反映 |

設定の正本は `config/llmo-prompt-targets.json` とする。初期volumeはすべて推定値であり、表示回数・引用数・順位の実績値は登録しない。

## 2. 指名は守る / 一般は攻める

指名検索は、オージャストやReブースを既に知る人の質問である。ここでは新しい需要を広げるより、正しい情報、事例、口コミが揃った状態を維持する。一方、社名を含まない一般検索は比較・選定段階の新規顧客に届く入口なので、第三者掲載と一次情報を増やして獲得を狙う。

## 3. ビッグ・ミドル・スモールの分類基準

| tier | 月間推定検索/プロンプト量の下限 | 判断 |
|---|---:|---|
| big | 1,000 | `volume >= 1000` |
| middle | 200 | `volume >= 200` かつ 1,000 未満 |
| small | 0 | 200 未満、または数値未確認 |

この境界は設定の `tierRules` と一致させる。実測CSVを得ても、台帳上の推定値と週次計測値を混同しない。

## 4. スモールプロンプトから攻める

smallは対象が具体的で、必要な事例・比較軸を絞りやすい。少数の高品質なページや第三者掲載で変化を作り、その型をmiddle、bigへ展開できる。

| 優先 | 一般smallプロンプト |
|---:|---|
| 1 | 展示会ブース制作 おすすめ |
| 2 | 展示会ブース デザイン会社 選び方 |
| 3 | 展示会ブース 小間 3×3 費用 |
| 4 | レンタルブース 再利用 おすすめ |
| 5 | 展示会ブース 施工 大阪 おすすめ |
| 6 | 学会 ブース出展 制作 依頼先 |

## 5. 充足4条件の定義と判定基準

| 条件 | 重み | doneにする基準 |
|---|---:|---|
| おすすめ記事への掲載 | 30 | 第三者の比較・おすすめ記事に自社名と有効なリンクが掲載され、URLを証拠として記録できる |
| 自社サイトの掲載条件ページ | 25 | 対象プロンプトの選び方・比較軸を明記した公開ページがあり、URLを記録できる |
| 対応する施工事例 | 25 | 対象の用途・地域・規模に対応する公開事例があり、URLを記録できる |
| 関連口コミ | 20 | 対象サービスに関する確認可能な口コミ・レビューがあり、URLを記録できる |

確認前は `done:false` のままにする。推測で完了扱いにせず、`--set-condition` で証拠URLと確認日を残す。

## 6. 週1計測の運用手順

1. Ahrefsから対象プロンプトのCSVをエクスポートする。
2. `node tools/llmo-prompt-tracker.mjs --import export.csv --week 2026-W52` でdry-runする。
3. 一致・未一致、未計測表示、週次差分を確認する。dry-runは台帳を変更しない。
4. 問題がなければ同じコマンドに `--apply` を付ける。
5. `node tools/llmo-prompt-tracker.mjs --report --week 2026-W52` でレポートを生成する。

APIエンドポイントは推測実装せず、API鍵がない環境も手動CSVだけで完結させる。空欄や不正な数値は補完せず「未計測」とする。

## 7. コマンド早見表

```text
node tools/llmo-prompt-tracker.mjs --list --tier small
node tools/llmo-prompt-tracker.mjs --select-small --limit 6
node tools/llmo-prompt-tracker.mjs --check
node tools/llmo-prompt-tracker.mjs --import seo/data/llmo-prompt-sample.csv --week 2026-W52
node tools/llmo-prompt-tracker.mjs --import export.csv --week 2026-W52 --apply
node tools/llmo-prompt-tracker.mjs --report --week 2026-W52 --output seo/reports/llmo-prompt-2026-W52.md
node tools/llmo-prompt-tracker.mjs --set-condition g-booth-osusume caseStudy --evidence https://orgiast.jp/example/
```

## 8. 関連ドキュメント

- X-0165: `docs/ai-news-x0165-llmo-measurement-five-steps.md`
- X-0149記事: `articles/x-0149-llmo-prompt-strategy/`
- X-0145: `docs/ai-news-x0145-seo-two-system-approach.md`
- GSC補完計測: `tools/llmo-gsc-measure.mjs`
