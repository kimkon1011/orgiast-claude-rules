# followup-ledger 誤上書き status 復元ツール 実装報告

## 実データ dry-run

実行コマンド（`--apply` なし）:

```text
node tools/followup-restore-overridden-status.mjs --ledger %USERPROFILE%\.claude\followup-ledger\ledger.json
```

件数内訳:

```text
対象件数: 130
復元できる件数: 4
復元元不明の件数: 126
```

実データの `ledger.json` は書き換えていない。

## 変更ファイル

- `tools/followup-restore-overridden-status.mjs`
- `tools/followup-restore-overridden-status.test.mjs`
- `CODEX_REPORT.md`

## テスト結果

```text
node --test tools/followup-restore-overridden-status.test.mjs
tests 5
pass 5
fail 0
```

確認項目:

1. 必須列不足だけで止まった行を、誤上書き時刻より前の同一IDの最終履歴 status へ戻す。
2. `／従来理由:` を含む行を対象外にする。
3. 履歴が無い行を変更せず、復元元不明に数える。
4. dry-run でファイルを1バイトも変更しない。
5. `--apply` で同一ディレクトリにバックアップを作り、復元履歴を追記する。

依頼IDが空の行は履歴との一意な対応を証明できないため、推測せず復元元不明として扱う。
