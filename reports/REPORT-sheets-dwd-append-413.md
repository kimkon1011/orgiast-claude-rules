# REPORT — sheets-dwd append の HTTP 413 修正

## 作業環境
- worktree 絶対パス: `C:\Users\kimko\.claude\worktrees\sheets-dwd-413-20261220-001308`
- ブランチ: `fix/sheets-dwd-append-413`（base: `origin/main` = `efa6ebe0a`）
- コミット SHA: `b28420dcee17d4272fd658fe3cf8b86096651b35`（短縮 `b28420dce`）
- 変更ファイル: `tools/lib/sheets-dwd.mjs`、`tools/lib/sheets-dwd.test.mjs` の2ファイルのみ（155 insertions / 26 deletions）
- `C:\Users\kimko\.claude\nightly-repo` 直下は一切変更していない（作業は上記 worktree 内で完結）
- 実装は Codex（`tools/codex-do.mjs`）へ委譲、設計・指示・差分レビュー・テスト実行は Claude（§1.17 の分担）

## 正本ルールを読んだ根拠
作業開始前に正本 `https://github.com/kimkon1011/orgiast-claude-rules/blob/main/RULES-MASTER.md` を raw で取得して読んだ（取得コマンド `curl -sL .../main/RULES-MASTER.md`、取得結果 78,771 行、ローカル保存先 `/tmp/RULES-MASTER.md`）。
本作業に直接効いた節と適用内容:
- 「Codex禁止の撤回の決定記録」（2026-12-11 金さん決定・§1.17 の分担へ復帰）→ 実装を Codex に委譲し、Claude は設計・指示・レビュー・検証を担当した。
- 同節「Codex が実装した diff は削除行まで必ず読み、依頼の範囲外の変更が混じっていればマージしない」→ `git show` で本体・テストの全差分を削除行まで確認した（結果は下記「要件3の確認」）。
- 「Claude Codeのセッションはopusを基本にする」（2026-12-10）→ 本セッションは opus で指揮・判断。
- 「解釈が長期的利益と衝突して見えたら、実行前に金さんへ確認する」（2026-12-11）→ 要件に明記されていないが修正しないとデータ破壊になる箇所を見つけたため、勝手に握りつぶさず本 REPORT の「要件外だが必要だった修正」に明示した。
- 「すべての提案と金さんへの連絡は『2原則』に照らしてから出す」（2026-12-15）→ 長期：413 後に既存行を上書きする潜在事故を同時に塞いだ／手間：追加の手作業 0 回。

## 問題と修正の要約

### 根本原因
`append` は割り当て行の算出のため、タブ全体を `valueRenderOption=FORMULA` で読む生の `request()` を直接呼んでいた。
大きいタブではこの GET が HTTP 413 になり append 自体が失敗していた。
`get()` には 413 の行チャンク分割フォールバックが既にあったが、`getValues` が `UNFORMATTED_VALUE` 固定だったため append からは利用できなかった。

### 変更内容
1. **`valueRenderOption` の引数化（要件1）**
   - `getValues(id, range, valueRenderOption = 'UNFORMATTED_VALUE')`
   - `get(id, range, valueRenderOption = 'UNFORMATTED_VALUE')`
   - 2引数の `get(id, range)` は従来どおり `UNFORMATTED_VALUE` で動作（既存呼び出し側は無変更）。
   - 413 フォールバック内の `readChunk` → `getValues` にも同じ option を伝播。これが無いと分割読みだけ UNFORMATTED になり、末尾の見えない数式セルが落ちて保護が破れる。
2. **append の割り当て読み取りを `get` 経由に（要件2）**
   - `before = (await request(id, '/values/<tab>?valueRenderOption=FORMULA')).values ?? []`
     → `before = await get(id, readRange, 'FORMULA')`
   - 既存 try/catch（失敗時に自分のロックだけ `deleteOwnedLock` で解放してから元エラーを throw）はそのまま維持。
3. **要件外だが必要だった修正（下記「要件外だが必要だった修正」を参照）**

## 要件外だが必要だった修正（勝手な拡張ではなく、要件2を成立させるために必須）

### (A) `get` の 413 フォールバックが「タブ名のみの範囲」で動かなかった
append の `readRange` は `quoteTab(resolved.title)` ＝ `'タブ名'`（行・列指定なし）。
実測: `parseA1Range("'history'")` は `Invalid A1 range: 'history'` を **throw する**。
```
$ node -e "parseA1Range(\"'history'\")"  →  THROW: Invalid A1 range: 'history'
```
つまり単純に `get(id, readRange, 'FORMULA')` へ置き換えただけでは、413 発生時にフォールバックが parseA1Range で落ち、**要件2の「413 チャンク分割フォールバックを効かせる」が成立しない**。
修正: 413 ハンドラで範囲が「タブ名のみ」かを先に判定し（クォート付き `'タブ名'`／`''` エスケープ／`タブ名!` ／非クォートの全形）、その場合は `metadata(id)` の `gridProperties.rowCount` / `columnCount` から `A1:<最終列><rowCount>` として分割読みする。

### (B) 列が A 列だけに狭まり、B 列以降の行を数え漏らす
従来の `endColumn = parsed.endColumn ?? startColumn` だと全タブ範囲では `A1:A<n>` しか読まず、B 列以降にしか値がない行を見落として割り当て行がずれる。
(A) の修正で `columnLetters(columnCount)` まで読むようにした。

### (C) チャンク連結で行位置がずれ、既存データを上書きする恐れがあった（最も危険）
Sheets API の `values.get` は要求範囲の**末尾の空行を省略して返す**。
従来の `[...chunkA, ...chunkB]` 単純連結では、中間チャンクが短く返ると以降の行が前方にずれ、`before.length` が過小になり `updateCells` の `rowIndex` が**既存データの上に乗る**（データ破壊）。
修正: 各チャンクの結果をそのチャンクの担当行数ぶんに `[]` で埋めて正しい位置に配置し、全チャンク連結後に末尾の空行だけ trim して、分割しなかったときの API 返り値と同じ形に揃えた。行の昇順は維持。

これに伴い、既存テスト3本のモックが非現実的（2000行の範囲に2行だけ返す）だったため、実 API 挙動に合わせて**モック側のみ**を現実的な形に直した。テストの意図（分割範囲・順序・再分割・エラー伝播）は変更していない。この3本は修正前のコードでも pass することを実測確認済み（下記 検証2）。

## 要件3の確認（ロック・appendDimension・updateCells は無変更）
`git show b28420dce -- tools/lib/sheets-dwd.mjs` を削除行まで全行確認した結果:
- `acquireAppendLock` / `deleteOwnedLock` / ロック TTL・リクレーム・解放確認: **差分なし**
- `appendDimension` の push 条件とパラメータ: **差分なし**
- `updateCells`（`start.rowIndex` / `cellRows` / `fields`）: **差分なし**
- append の read-back・`matches` 判定・`updatedRange` 生成: **差分なし**
- 本体の変更は `getValues` / `get` / append の `before` 代入 1 行のみ。依頼範囲外の変更は混入していない。

## テスト結果（すべて Claude 自身が実行して実測）

### 検証1: 指定された2本のテスト
```
$ node --test tools/lib/sheets-dwd.test.mjs
ℹ tests 66
ℹ pass 66
ℹ fail 0
ℹ duration_ms 623.7948
```
```
$ node --test tools/followup-ledger.test.mjs
ℹ tests 55
ℹ pass 55
ℹ fail 0
ℹ duration_ms 5101.0606
```

### 検証2: 追加テストが本当に欠陥を捕まえるか（検査が効いている証拠）
本体だけを修正前（`b28420dce^`）に戻して同じテストを実行:
```
ℹ tests 66
ℹ pass 64
ℹ fail 2
```
→ 新規追加した2本が修正前コードで確実に fail する。検査が空振りしていないことを確認した。
（本体は実行後すぐ修正版へ復元し、`git status` が clean であることを確認済み）

### 追加したテスト（要件4）
1. `append allocation read recovers from 413 with full-width FORMULA chunks and preserves omitted rows`
   - タブ全体の FORMULA GET → 413 → metadata（rowCount 4001 / columnCount 3）→ チャンク GET 3本 → ロック create → write+release → read-back の順を検証
   - チャンク GET の URL に `valueRenderOption=FORMULA` が付くこと
   - チャンク範囲が A 列だけでなく `:C`（columnCount まで）を含むこと
   - 中間チャンクが末尾空行を省略して短く返っても `updateCells.start.rowIndex` が正しい割り当て行 4000 になること
   - 最終データ行を数式のみの行（`=IF(TRUE,"","")`）にして、見えない数式セルの保護も同時に検証
   - タブ名のクォートエスケープ（`'Kim''s ledger'`）も経路として検証
2. `append releases its owned lock when FORMULA chunks still return 413 at one row`
   - 1行まで分割しても 413 が続く場合、自分のロックの `deleteDeveloperMetadata` を POST してから**元のエラー**を throw する（既存 try/catch が維持されている証拠）

## 制約の遵守
- 実スプレッドシートへの書き込み・読み取り: **一切なし**。テストは `fetchImpl` を差し替えたモックのみ（要件6）。
- Claude API / `@anthropic-ai/sdk` / `api.anthropic.com` / `claude-*` の新規導入: **なし**（要件7）。
- `nightly-repo` 直下の `tools/register-nightly-tools.ps1` の既存変更には触れていない。

## git status（worktree 内・最終）
```
$ git -C <worktree> status --short
(空＝clean)
```
本報告はコミット SHA を記載する都合上コミット後に作成しましたが、このPCの自動 session-rescue hook が 00:25 に本ファイルを
`8773d94e5 docs(sheets-dwd): 413 チャンク fallback 対応の作業報告を追加` として自動コミットしました（ブランチ・内容とも正しいためそのまま採用）。
最終的なブランチ上のコミットは以下の2つです。
- `b28420dce` fix(sheets-dwd): append の割り当て読み取りを 413 チャンク分割対応の get 経由にする（本体＋テスト）
- `8773d94e5` docs(sheets-dwd): 413 チャンク fallback 対応の作業報告を追加（本 REPORT）＋ 後続の追記コミット

## 残っていること（判断が要るもの）
- この worktree はまだ push / PR 作成をしていません（依頼範囲外のため実施せず）。PR にする場合はご指示ください。
- 上記 (C) により既存テスト3本のモックを現実の API 挙動に合わせて直しています。レビュー時はここを重点的にご確認ください。

## ファイル名についての注記
依頼では `REPORT.md` の作成を指示されましたが、この worktree のルートには既に **追跡済みの `report.md`**（X-0059 自律型サイト改善ループ 監査CLI の作業報告、2026-12-12）が存在します。
Windows のファイルシステムは大文字小文字を区別しないため `REPORT.md` を作ると既存 `report.md` を上書きしてしまいます（実際に一度上書きが発生したため、`git checkout -- report.md` で即時復元し、worktree が clean であることを確認済みです）。
そのため本報告は **`REPORT-sheets-dwd-append-413.md`** として作成しました。

## 引き継ぎセッションでの再検証（2026-12-20）
前セッションの成果を本セッションで引き継ぎ、正本 RULES-MASTER.md を再取得（78,771 行）したうえで差分を削除行まで再レビューし、両テストを再実行した。
```
$ node --test tools/lib/sheets-dwd.test.mjs    → tests 66 / pass 66 / fail 0
$ node --test tools/followup-ledger.test.mjs   → tests 55 / pass 55 / fail 0
```
本ファイルをコミットして worktree を clean にした。

## 追加で実測した回帰確認（最終報告前）

### 呼び出し側の互換性
`get` を3引数にしたことで既存呼び出しが巻き込まれていないかを確認した。
`grep -rn "sheetsGet(\|sheets\.get(\|client\.get(" tools --include=*.mjs`（テスト除く）の結果、
`sheets.get(...)` / `client.get(...)` の呼び出しは `beeper-attachment-archive` `case-dashboard` `deadline-ledger` `deadline-watch` `expense-leak-check` `followup-ledger` ほか全件が **2引数のみ**。
第3引数にオプションオブジェクト等を渡している箇所は **0件**（`valueRenderOption=[object Object]` になる経路は存在しない）。

### nightly-repo 直下の無変更確認（作業後）
```
$ git -C C:/Users/kimko/.claude/nightly-repo status --short
 M tools/register-nightly-tools.ps1
```
セッション開始時のスナップショットと同一の1行のみ。本作業による変更は入っていない。

### 既知の軽微な挙動（害なし・記録のみ）
非クォートで `!` を含まない範囲（例 `A1:Z`）が 413 になった場合、タブ名のみかを判定するために `metadata(id)` を1回余分に取得する。
結果は従来どおり `parseA1Range` 経路にフォールバックするため、返り値への影響はない。
