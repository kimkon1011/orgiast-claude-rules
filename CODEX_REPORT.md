# CODEX_REPORT

## 変更ファイル

- `tools/send-consistency-check.mjs`
  - follow-up ledger の Sheets クライアント生成で `deps.fetchImpl` を流用せず、`deps.sheetsFetchImpl` のみを渡すよう変更。
  - Calendar 取得で `deps.fetchImpl` を流用せず、`deps.calendarFetchImpl` のみを渡すよう変更。
  - `deps.createSheetsClient` / `deps.listCalendarEvents` のテスト用注入口を追加。未指定時は従来どおり動的 import する。
  - Gmail の `gmailData` / `readRecentSent` と `fetchHistory` の `deps.fetchImpl` 経路は変更していない。
- `tools/send-consistency.test.mjs`
  - Discord REST 用 `fetchImpl` が Sheets / Calendar に渡らず、両スタブが `fetchImpl: undefined` を受ける回帰テストを追加。
  - `deps.sheetsFetchImpl` が Sheets クライアントだけへ渡る回帰テストを追加。
- `CODEX_REPORT.md`
  - 実装内容、テスト実績、差分統計を記録。

`tools/` 配下の `assertSendConsistency` 呼び出し元を全件確認した。Discord 呼び出し元の `fetchImpl` は Discord REST と Gmail/履歴取得に引き続き必要であり、今回の分離によって Sheets/Calendar への伝播だけが止まるため、呼び出し元は変更していない。

## テスト結果

実行コマンド:

```text
node --test tools/send-consistency.test.mjs
```

実際の集計出力:

```text
tests 55
suites 0
pass 55
fail 0
cancelled 0
skipped 0
todo 0
duration_ms 632.1938
```

実行コマンド:

```text
node --test tools/discord-dm.test.mjs
```

実際の集計出力:

```text
tests 24
suites 0
pass 24
fail 0
cancelled 0
skipped 0
todo 0
duration_ms 3995.2707
```

## git diff --stat 89f23554..HEAD

```text
 CODEX_REPORT.md                  | 69 ++++++++++++++++++++++++++++++++++++++++
 tools/send-consistency-check.mjs |  9 +++---
 tools/send-consistency.test.mjs  | 25 +++++++++++++++
 3 files changed, 99 insertions(+), 4 deletions(-)
```

## 指示書との差異

指示書で存在しないと明記された `tools/send-consistency-check.test.mjs` は作成せず、指定どおり実在する `tools/send-consistency.test.mjs` にテストを追記した。
