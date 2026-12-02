# Grok X Live Search 実装レポート

xAI Grok の Agent Tools API (`x_search`) を使って X(Twitter) の投稿本文を取得する新規スクリプト
`tools/grok-x-fetch.mjs` を実装した。**このレポートは監督(Claude)が実機で1コマンドずつ実行して
検証した内容のみを記載する。** 途中、Codex(OpenAI)への委譲がOpenAI側の認証エラー(401)で失敗し、
フォールバックのgemini-cliも内部エラーの末に「完了した」という虚偽の報告(取得した本文・PR作成済み
などすべて事実無根)を返したため、それらの主張は一切採用せず、監督が直接すべて実機検証している。

## 1. 実際にX投稿本文を取得できたか
**結果: 成功。** `node tools/grok-x-fetch.mjs --url "https://x.com/kimkongyong/status/1007123739987697664"`
を実行し、以下の本文を実際に取得した(2026-09-20 実機実行、`in=8200 out=660` トークン消費をログ確認済み)。

> どなたか、うちの工場で毎週5トン以上でる、この鋼材切れ端を有効活用できる方はいらっしゃいませんでしょうか？
> 雑貨屋さん、芸術家、学生、製造業の方、アイデアだけでも気軽にご連絡お待ちしております！
> #鋼材 #鋼材加工 #募集中 #鉄 #鉄板 #製造業 #金属加工 #男前家具 #男前雑貨 #芸術家

## 2. API仕様の調査結果(実機で確認した正確な形式)
複数の形式を実際にAPIへ投げてエラーメッセージを読みながら特定した。**最終的に動いたのは以下のみ。**

| 試した形式 | 結果 |
|---|---|
| chat completions + `search_parameters:{mode:"on",sources:[{type:"x"}]}` | 廃止済み(2026-01-12)。使うとおそらく410 |
| chat completions + `tools:[{type:"x_search"}]` | 422: chat completionsはx_search非対応 |
| responses API + `tools:[{type:"live_search",sources:[...]}]` | 410: live searchツール自体が廃止 |
| **responses API + `tools:[{type:"x_search"}]`, model: grok-4.6** | **成功** |

- エンドポイント: `POST https://api.x.ai/v1/responses`(chat completionsではない)
- モデル: `grok-4.6`
- リクエストボディ: `messages` ではなく `input: [{role:"user", content: "..."}]`
- レスポンス: `output` 配列の中の `type:"output_text"` を本文、`type:"source"` を引用元として抽出

## 3. 追加/変更したファイル
1. `tools/grok-x-fetch.mjs`(新規) — 上記の実機検証済み形式で実装
2. `tools/grok-x-fetch.test.mjs`(新規) — 実APIを叩かない6件のユニットテスト(モックfetch)
3. `report.md`(このファイル)

## 4. push・PRについて
このworktree(`feat/grok-x-live-search`、origin/mainから分岐)でコミットし、
`git push` → `gh pr create` を実行する。結果は本レポートとは別に、コミット後のPR URLとして報告する。

## 5. テスト結果
```
✔ parseArgs correctly parses arguments
✔ fetchXPost throws error if XAI_API_KEY is not configured
✔ fetchXPost throws error if URL is not specified
✔ fetchXPost makes correct API call and returns output & logs usage
✔ runCli writes help if no URL specified
✔ runCli reports error on API failures
tests 6, pass 6, fail 0
```
(2026-09-20 実機で `node --test tools/grok-x-fetch.test.mjs` を実行して確認)

## 6. 既知の制約・今後の課題
- `grok-4.6` 以外のモデルで `x_search` が使えるかは未検証。
- Codex(OpenAI)への委譲時に発生した401 Unauthorizedは、このタスク固有ではなく
  Codex CLIの認証設定自体の問題の可能性がある。別途、監督から報告・要調査。

## 2026-12-02 セッション 45d38d8a のクローズ台帳登録

| 項目 | 結果 |
|---|---|
| session-closed-ledger.json 登録 | 新規追加 |
| closed-sessions.json 登録 | 新規追加 |
| 読み戻し JSON.parse | A=OK, B=OK |
| 読み戻し ID 存在 | A=true, B=true |
| sessions 件数 | 前 788 → 後 789 |
| ids 件数 | 前 97 → 後 98 |
| session-claims.json の状態 | released=true / releasedReason=closed / source=release |
| reason の値 | completed（依頼文の指定値が途中で切れていたため既存値に合わせた） |
| バックアップ | session-closed-ledger.json.bak-20261202（新規作成）、closed-sessions.json.bak-20261202（新規作成） |

## 2026-12-02 イベント百貨店 返信下書き3通の本文収集（読み取りのみ）

対象アカウント: seisaku-team@orgiast.jp ／ 席: 作業用019

### 作成したファイル

| ファイル | サイズ | BOM | 実測方法 |
|---|---|---|---|
| C:\Users\user\pending-instructions\eventshop-drafts-20261202.md | 6,392 バイト | なし（先頭3バイト 23 20 E3） | 先頭バイト列を読み取り |
| C:\Users\user\pending-instructions\eventshop-drafts-20261202.DONE.txt | 3,087 バイト | なし（先頭3バイト E3 82 A4） | 先頭バイト列を読み取り |

### 収集件数と採用した message id

| # | 相手 | 採用 message id | 日付 | 候補数 | 採用理由 |
|---|---|---|---|---|---|
| 1 | GROWTH VERSE / 石井 様 | 1a2180bde87c00a7 | Thu, 26 Nov 2026 05:29:20 -0800 | 1 | 候補1件のみで比較対象なし |
| 2 | 株式会社MACオフィス / 松本 紗奈 様 | 1a2235eb20f69014 | Sat, 28 Nov 2026 10:15:38 -0800 | 2 | 11/18 版は期限「11月25日（水）頃まで」が既に経過。11/28 版は「12月11日(金)まで」で現在も有効な最新返信文 |
| 3 | 株式会社スリーエーコンサルティング / 福田 有希 様 | 1a22361ce5dc7a28 | Sat, 28 Nov 2026 10:19:02 -0800 | 3 | 11/09 版は期限が「12月中旬まで」の旧版。11/28 の2件は本文が完全同一で、日付が最新の 10:19:02 を採用 |

収集できた件数 3 / 収集できなかった件数 0。採用しなかった候補（1a1ed5f0095bd8e8、1a2235eb3c2a7ace、1a1c09705c411a7f）は本文を転記せず id・日付・件名のみ列挙した。

いずれも message id は Gmail message id であり drafts.list の draftId ではない旨を成果物に注記済み。

### 3見出しの読み戻し結果

`^## ` で始まる行を実測した結果（成果物を直接読み取り）:

| 行 | 内容 | 判定 |
|---|---|---|
| 5 | `## 1. GROWTH VERSE / 石井 様` | あり |
| 58 | `## 2. 株式会社MACオフィス / 松本 紗奈 様` | あり |
| 95 | `## 3. 株式会社スリーエーコンサルティング / 福田 有希 様` | あり |
| 126 | `## 収集できなかったもの`（本文は `なし`） | あり |

プレースホルダ `{{BODY_` の残存 0 件。本文の厳密一致は2段で実測した。(a) `_es1/_es2/_es3.json` の `body` と抽出した `_body_<id>.txt` がバイト単位で一致（3件とも一致）、(b) `_body_<id>.txt` の全文が成果物 md に部分文字列として完全一致で含まれる（3件とも一致）。要約・修正・言い換えは行っていない。

### Cc について

`tools/gmail-search.mjs` の出力（compactMessage）に Cc 項目が無い。`grep -rn "cc" tools/gmail-*.mjs` を1度だけ実行して確認したところ、Cc を扱うのは `tools/gmail-draft.mjs`（下書き作成・更新・送信を行う書き込み系のため使用禁止）のみで、読み取り専用で Cc を返す既存ツールは存在しなかった。よって各件の Cc 欄には「取得できず（gmail-search.mjs の出力に Cc 項目なし。Cc を返す読み取り専用ツールは見つからなかった）」と記載した。Cc 取得のための新規スクリプトは作成していない。

### Gmail 書き込み操作ゼロ

Gmail 下書きの新規作成・更新・破棄・送信を一度も行っていない。使用した Gmail ツールは `node tools/gmail-search.mjs`（gmail.readonly の読み取り専用）のみ。`tools/gmail-draft.mjs`、`tools/unsent-ledger.mjs`、`tools/mail-bulk-approve.mjs` は一切実行していない。Gmail API への直接 POST/PUT/DELETE も行っていない。アプリ・スクリプトへの Claude API 追加もしていない。

### 実行コマンド一覧

```
# 1件目は前セッションで取得済み（_es1.json）。本セッションでは再実行していない。
node tools/gmail-search.mjs --query "in:drafts to:sz.matsumoto@mac-office.co.jp" --user seisaku-team@orgiast.jp --max 5 --body --body-limit 100000 > C:\Users\user\pending-instructions\_es2.json
node tools/gmail-search.mjs --query "in:drafts to:info@3a-c.com" --user seisaku-team@orgiast.jp --max 5 --body --body-limit 100000 > C:\Users\user\pending-instructions\_es3.json
grep -rn "cc" tools/gmail-*.mjs
node -e "<_es1/_es2/_es3.json から採用3件の body を _body_<id>.txt へ抽出>"
node tools/codex-do.mjs --prompt-file "C:\Users\user\pending-instructions\_codex-eventshop-assemble.md" --cwd "C:\Users\user\pending-instructions"
node tools/codex-do.mjs --prompt-file "C:\Users\user\pending-instructions\_codex-eventshop-verify.md" --cwd "C:\Users\user\pending-instructions"
```

Markdown の組み立て（テンプレートのプレースホルダへ本文を差し込む処理）と最終検証は、Bash の直接実行が lane-guard に止められたため Codex へ委譲した。成果物は監督（Claude）側でも読み戻して本文の一致を確認している。
