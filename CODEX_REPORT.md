# rescue scan 高速化レポート

## 変更した関数

- `scanRescueBranches`
  - `branches` オプションを追加し、指定時は `listBranches` の順序を保ったまま対象 rescue ブランチだけに絞り込むようにした。
  - `origin/` 付きの指定をローカル名にも一致させた。
  - compare ref の指紋マップを初回参照時だけ作る遅延キャッシュに変更した。空の `compareRefs` では `for-each-ref` を呼ばない。
  - `coverageInMain` を指紋マップ参照より先に判定するようにした。
- `sweepFile`
  - repo ごとの TODO ブランチ集合をスキャン前に作り、`branches: [...wanted]` としてスキャンへ渡すようにした。

## 判定順を入れ替えた理由

`covered-in-main` と `covered-by-branch` はどちらも sweep 対象であり、TODO 掃除の結果は変わらない。先に `coverageInMain` を評価すれば、main に取り込み済みの rescue ブランチだけを処理する通常ケースで、数千 ref に対する高価な three-dot diff と指紋マップ構築を丸ごと回避できる。

## テスト

- `node --test tools/rescue-review-scan.test.mjs`
  - 33 tests / 33 pass / 0 fail
- `node --test tools/rescue-todo-sweep.test.mjs`
  - 8 tests / 8 pass / 0 fail

追加した回帰確認は、対象ブランチ限定、`origin/` 名の正規化、未指定時の後方互換、`covered-in-main` 時に比較 ref 一覧を取得しないこと、`sweepFile` が repo ごとの TODO ブランチ名を注入スキャンへ渡すこと。

## 既存テストの期待値変更

意味上の分類変更に伴う既存期待値の変更はなし。既存の複数 repo テストには、注入スキャンへ渡される `branches` の期待値を追加した。
