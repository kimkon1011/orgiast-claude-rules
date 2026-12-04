# CODEX_REPORT

## 変更したファイル

- `tools/lib/followup-schema.mjs`
- `tools/followup-ledger.mjs`
- `tools/followup-ledger.test.mjs`
- `CODEX_REPORT.md`

## 変更内容

- `normalizeRow` は必須列不足を `missingRequired` と `missingRequiredLabel` に記録し、既存の `status` / `statusReason` を書き換えないようにした。
- 新規登録の `add` 経路だけが必須列不足を「止まった」にし、従来の状態理由連結形式と ALERT 対象化を維持するようにした。
- 実データファイルと外部サービスは変更していない。

## 追加・更新したテスト

- 追加: `必須列不足の既存行は状態を保持し、欠落項目だけを注記する`
  - `requestedBy` が空でも `status=依頼中` と既存の `statusReason` が保持されること。
  - `missingRequired` に `requestedBy` が入り、日本語ラベルが生成されること。
- 更新: `T15 必須列不足の直接追加は止まった＋ALERT`
  - `add` 経路で必須列が欠けた新規行は従来どおり「止まった」になり、`statusReason` が `必須列不足:` で始まり、ALERT に記録されること。

## テスト結果

- 実行: `node --test tools/followup-ledger.test.mjs`
- 結果: 47 tests / 47 pass / 0 fail / 0 skipped
- 差分検査: `git diff --check` pass
- followup-schema 専用の別テストファイルは存在しないため、schema の回帰は `tools/followup-ledger.test.mjs` で検証した。
