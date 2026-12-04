# CODEX_REPORT

## 修正内容

`tools/rescue-review-scan.mjs` に `exactlyCoveredByMain({ git, dir, main, branch, names })` を追加した。
rescue ブランチが触った全パスを対象に、次の二点比較で main と branch の現在内容を直接比較する。

```text
git diff --name-only <main> <branch> -- <touched paths...>
```

差分が空なら `covered-in-main` とし、`coveredInMain: { exact: true }` を記録する。パス一覧が空の場合や git 実行が失敗した場合は `false` とし、従来の判定へフォールバックする。

評価順は既存の `already-upstream`、`ignored-only`、`duplicate` を変えず、`duplicate` の後、行単位の `coverageInMain` より前に厳密判定を置いた。厳密判定が `false` の場合だけ従来の `coverageInMain` と `coveredBy` 判定へ進む。`patch === ''` の早期判定も変更していない。

## 行単位判定だけでは足りなかった理由

従来の `coverageInMain` は、パッチの追加行が main に存在する割合と、削除行が main に残る割合で分類していた。`}` や同一の関数呼び出しのような共通文字列は、削除対象とは別の場所に正当に残ることがある。その場合、対象ファイルの最終内容が main と完全一致していても「削除行が main に残っている」と数えられ、`unique` に取りこぼす。

今回の厳密判定は、行の所在や重複に依存せず、ブランチが触ったファイルの最終内容そのものを二点比較するため、この誤判定を解消する。

## 追加テスト

- 触ったファイルが main と完全一致し、削除行と同じ文字列が同じファイルの別位置に残る場合でも `covered-in-main` / `coveredInMain.exact === true` になる。
- 触ったファイルが main と異なる場合は `unique` のままで、`coveredInMain.exact` は付かない。
- 注入した git の呼び出し引数を記録し、厳密判定が `main...branch` ではなく `main branch` の二点比較を使う。

## テスト結果

```text
node --test tools/rescue-review-scan.test.mjs
tests 36
pass 36
fail 0
cancelled 0
skipped 0
todo 0
```

```text
node --test tools/rescue-todo-sweep.test.mjs
tests 8
pass 8
fail 0
cancelled 0
skipped 0
todo 0
```
