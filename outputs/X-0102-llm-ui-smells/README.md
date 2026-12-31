# X-0102 LLM UI Smells benchmark

再現可能な入力・モデル契約・採点器はリポジトリ直下の次の資産にある。

- `config/x0102-llm-ui-smells.json`
- `prompts/x0102-llm-ui-smells-negative.md`
- `tools/x0102-llm-ui-smells-benchmark.mjs`
- `docs/ai-news-x0102-llm-ui-smells-benchmark.md`

このディレクトリには課金APIの生成結果を含めていない。モデル別比較は未実測である。`prepare` の出力先に日付別runを作り、42件すべてが揃ったときだけ `score` の改善値を比較する。

## manifest の再生成

`manifest.json` はコミットしない。中身は上記の config と prompt から決定的に作られ、実行ごとに変わるのは `createdAt` だけのため（2026-12-17 に2回生成して `createdAt` 以外が一致することを確認）。

```
node tools/x0102-llm-ui-smells-benchmark.mjs prepare --out outputs/X-0102-llm-ui-smells/generated-manifest
```

期待値: `jobs` 42件、`measured: false`、`policy.externalCalls: 0`、`policy.fallback: null`。
