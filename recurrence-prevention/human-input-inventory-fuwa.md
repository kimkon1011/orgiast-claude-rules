# ふわ側の手順：本人入力の棚卸し（事故#109）— 指示 20270102-1112-015-kaizen-ota-user-input-zero

正本: 作戦ボード「決まり」タブ R-739（https://docs.google.com/spreadsheets/d/1RbRvchDbqTPNemTAArDcOVbCZNNaBnlTFTrsrjp06wU/edit）。この手順書は案内で、AGENTS.md には節への案内2文だけを書く。

## 1. 金さんへ「金さんの作業・入力」を出す前（毎回）

1. gb-reports `human-input-inventory/PUSHABLE.md` を読む（無ければ `node tools/human-input-inventory.mjs pushable --write` で作る）。
2. そこにある項目だけを金さんへ出す。
3. 無い項目は出さず、担当PCへ「棚卸しして」と指示する（`order-<PC>.md`）。
4. 棚卸しの記録がある項目には `[棚卸し: case#item]` を付けてから金さんへ出す。

## 2. node が使えない場合

1. 既存の `human-input-inventory/<case>.json` を写して手動で項目を作る。
2. 各経路（パスワード生成・メール確認・保存ログイン・会社情報など）を試し、結果を書く。
3. 結果と証跡・時刻を記録し、node が使える担当PCで `check` と `pushable --write` を実行する。手書きで PUSHABLE に追加しない。

## 3. 止め方

- 環境変数 `HUMAN_INPUT_INVENTORY_GATE=off` で Stop ゲートを停止できる。
- この変数は Stop ゲートのみを止める。ふわのチャットの分類器は引き続き判定する。
- 一時停止が必要なら担当PCへ連絡する。

## 4. 自己点検

- 「AI の効率のためにユーザーや人の手間を犠牲にしていないか？」の答えに、本人入力に分類した項目数と棚卸しの有無を含める。
