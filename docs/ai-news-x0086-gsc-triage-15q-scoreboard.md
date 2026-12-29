# X-0086: GSC20分トリアージと15質問スコアボード — 減クリックページを「自社しか書けない証明」で分類し、出展検討者の15質問でAI可視性を測る

> 2026-12-13 調査・実装。自動セッションによる。
> 関連: [X-0110: Google少クリックでもAI引用を測る](ai-news-x0110-google-low-clicks-ai-citations.md) ／ [X-0112: GSCとAI引用を読んでから直す](../research/ai-news-x0112-gsc-mcp-citation-audit.md) ／ 次段階: X-0085（GSC接続）

## 概要

元投稿の実測では、あるサイトが**1日約20クリックから1,387クリック**に増え、AI検索経由のインプレッションは**約2,600/日から約4,100/日**へ伸びた（投稿の主張値。当方では未検証）。一方で Google 検索のクリックは減るページが出てくる。そこで投稿は2つの習慣を提案している：

1. **GSC20分トリアージ**: Search Console の「比較」で前後期間（例: 12/8前後）のページ別クリックを見て、**減クリック上位10ページ**を3分類する。
2. **15質問スコアボード**: プライベートウィンドウで ChatGPT・Gemini・Perplexity に**買い手が実際に聞く質問15個**を投げ、**指名された会社・引用されたサイト**を記録する。

オージャストでは、ブース制作まわりのページの減クリックを同じ手順で洗い、「施工写真・実績など自社しか書けない証明」の有無で分類する。証明のあるページはAI引用の資産、無いページはAIに置き換えられる汎用情報だからである。

## 3分類の定義（自社しか書けない証明で分ける）

| 分類 | 条件 | 次の一手 |
|---|---|---|
| **A** | 施工写真・実績が揃い、機械可読（alt・構造化でAIに読める） | 引用されやすい資産。メタ・内部リンクを整えるだけ |
| **B** | 証明なし（他社でも書ける一般解説・費用の一般論） | AIが自社を経由せず答えられる。施工写真・実績・単価への差し替え |
| **C** | 証明はあるが機械可読でない（alt無し画像・実績が画像のみ） | 修正でAへ移行できる最優先ページ |
| 未照会 | 証明フラグを確認していないページ | 実ページスキャン（下記手順）でA/B/Cへ |

## 1. GSC20分トリアージ手順（オージャスト版）

1. Search Console（orgiast.jp）→ 効果 → **比較** → 日付の比較: `2026-11-10〜2026-12-07` vs `2026-12-08〜2026-12-12`（12/8前後）
2. ページタブ → クリック数の**減少量**で見る → 上位10ページの CSV 書き出し（比較の前・後で2枚）
3. 実ページの証明フラグを確認する（下記スキャン結果を更新する）
4. `node tools/x0086-gsc-triage.mjs triage --before <前.csv> --after <後.csv> --proof seo/data/x0086-booth-pages-proof-20261213.csv --out ai-visibility/x0086/triage.md` → 減クリック上位10ページの3分類表が出る

**本日の時点の限界**: このPCには Search Console の鍵が無い（`seo/export-search-console.mjs` 記載のブロッカーどおり `keys/` なしを 2026-12-13 に ls 確認）。APIでの前後比較は**未照会**。手順1〜2を人が GSC UI で行えば残りはツールが完走する（X-0085のGSC接続が通れば自動化できる）。

## 2. 15質問スコアボード（出展検討者がAIに聞く質問）

初期測定（2026-12-13、検索APIプロキシ。ChatGPT/Gemini/Perplexity 本体は手順3）。測定済み3問の結果:

| # | 質問 | オージャスト指名 | 代わりに引用されたサイト |
|---|---|---|---|
| 1 | 展示会ブース制作会社の選び方 | **否** | rosa.co.jp, imitsu.jp, hdt.co.jp, i-maku.com, exhibitionbooth-setup.net, canvas-works.jp |
| 5 | 展示会 小間 ブース制作 費用 内訳 | **否** | tenjikai.net, tohgashi.co.jp, faith-pd.co.jp, linkstrategy.jp, tra-tenjikai.com, rev-create.jp, list-finder.jp, flued.jp, hansokuest.jp |
| 15 | Re:ブース オージャスト 展示会（指名） | **有**（1位 orgiast.jp + rebooth.co.jp） | prtimes.jp, partners.eventbank.jp, x.com, instagram.com, wantedly.com |

読み取り: **指名クエリでは1位だが、汎用の買い手質問（選び方・費用）では1位も出ない**。費用・選び方の回答圏に展示会特化サイト（tenjikai.net等）とポータル（imitsu.jp等）が並び、オージャストは圏外。B分類（汎用解説しかない）ページを証明ある内容に差し替える、または費用ページへ実施工の単価・内訳を載せるのが次の一手。

未測定12問（2,3,4,6,7,8,9,10,11,12,13,14）は検索APIの429レート制限により当日測定できず、`unknown` として結果CSVに記録済み。冷却後に同じ手順で埋める:

```
node tools/x0086-gsc-triage.mjs scoreboard --results ai-visibility/x0086/x0086-scoreboard-results-20261213.csv --out ai-visibility/x0086/scoreboard.md
node tools/x0086-gsc-triage.mjs verify --triage ai-visibility/x0086/triage.md --results ai-visibility/x0086/x0086-scoreboard-results-20261213.csv
```

結果CSVの列: `question_no,question,engine,orgiast_listed,orgiast_url,cited_domains`。engine は ChatGPT/Gemini/Perplexity/google-proxy など測定経路を1行ごとに記録する（15問×3エンジン=45行に拡張できる）。

## 3. プライベート窓での本測定（元投稿どおり・手動）

1. ブラウザのプライベートウィンドウを3つ（ChatGPT・Gemini・Perplexity。ログインなし）
2. 15質問を1つずつ投入（上記の質問文をそのまま使う）
3. 回答内で**指名された会社名**と**引用サイトのURL**を行ごとに記録 → 結果CSVに追記（engine列を切り替える）
4. `scoreboard` コマンドでエンジン別の指名率を出す

## 4. 実ページ証明スキャン（2026-12-13 実測）

curl で実HTMLを読み、施工写真（uploads内の実写）・実績（社名・日付）・機械可読性（img alt）を確認した:

| ページ | 分類 | 実測内容 |
|---|---|---|
| /event/7564（マークスライフ様 展示会 Re:ブース実績） | **A** | 2026-07-14投稿・16画像すべてaltあり・実施工写真（uploads/2026/07） |
| /event/7623（全社オフサイト会議実績） | **C** | 実績・実写はあるが、22画像中7が alt=""（event-stage_censored.jpg）。altを足すだけでAへ移行できる |
| /topics/7495（表彰式演出アイデア7選） | **B** | 一般解説。10画像すべてaltありだが自社の施工写真・実績の証明なし。AIが自社経由なしで答えられるタイプ |

証明フラグの正本は `seo/data/x0086-booth-pages-proof-20261213.csv`。ページを追加するときは同じ列（url,施工写真,実績,機械可読）で追記する。

## ブロッカーと次の一手

| 項目 | 状態 |
|---|---|
| GSC 前後比較（12/8前後） | **未照会**（このPCに鍵なし。UI書き出し or X-0085の接続後にツールで完走） |
| 残り12問の検索API測定 | rate limit 冷却後に実施（結果CSVに追記して scoreboard 再実行） |
| ChatGPT/Gemini/Perplexity 本体測定 | 手動手順（§3）。結果は結果CSVに追記 |
| ツール | `tools/x0086-gsc-triage.mjs`（triage/scoreboard/verify）・テスト `tools/x0086-gsc-triage.test.mjs` 15件 |
