# PCごとの決まりを数える

リポジトリの直下で実行する。Node.js の標準機能だけを使い、AIやネットワークを使わない。調査元は読み取り専用。出力先には空のローカルフォルダか新しいパスを指定する。

```powershell
node tools/local-rules-inventory.mjs
node tools/local-rules-inventory.mjs --pc PC-01 --roots "C:\work,C:\sample" --out "C:\audit\run-a" --with-bodies
```

|引数|省略時と動作|
|---|---|
|`--home`|ホーム。既定は `os.homedir()`。以下では `~` と表す|
|`--repo`|比較元。既定は `~/.claude/nightly-repo`|
|`--roots`|カンマ区切り。既定は `~/Downloads` と `~/gb-reports`。起点を深さ0として4まで。子の `node_modules`、`.git`、`.venv`、`dist`、`build` は除外|
|`--out`|既定は `~/.claude/local-rules-inventory/YYYYMMDD-HHmm`。同じ分に再実行するときは別の出力先を指定|
|`--pc`|指定がなければ `~/.claude/fleet-pc-id`、同じ階層と比較元の `fleet-pc-map.json`、ホスト名の順。環境ファイルの値は使わない|
|`--with-bodies`|差分と独自の本文を `bodies/` に退避。省略時は作らない|

## 結果の見方

- 標準出力は `ok`、`pc`、`out`、`total`、`sendRelated` のJSON 1行。`total` は全区分の項目数で、同じ環境名が設定と送信関連の両方に入ることがある。
- `summary.json` の `items` が全項目。`counts` は区分別、`memoryCounts` はプロジェクト別の件数。`sendRelated` は共有分を含め、指定語に一致した記憶の件数。
- `summary.md` に件数表と差分・独自・エラーの一覧を出す。`ok: true` でも `error` があれば該当箇所は未確認。Gitを読めない場合は `unknown`。変更なしとは判定しない。
- ファイルは改行をLFにそろえ、SHA-256全体で比較する。表示は先頭12文字。共通と一致なら `common`、同じ場所にあり不一致なら `local-diff`、比較元になければ `local-only`。比較元の未コミット変更も反映されるため、最初にHEAD・枝・変更パスを確認する。
- `~/.claude/` 配下の規則は比較元直下の同じ相対パス、次に `.claude/` 配下を探す。作業先の指示は対応する相対パスか同名ファイルと比較する。記憶は共有側の同名と同内容を別々に記録する。`shared-memory/` の Markdown は `distributed` とし、本文退避から除く。プロジェクト側は共有側と同内容なら `common`、同名で内容が異なれば `local-diff`。
- `CLAUDE.md` は現行案内と開始・終了の両目印がある管理部分を分離する。残りは見出し行を含めて数える。見出し前の文章は見出し空欄。古い配布文を再生成せず、比較できない管理部分も確認対象に残す。
- 設定は比較元の同名設定と照合する。比較できるhookがないときと定期タスクは、コマンドの参照先が比較元内なら `common` とする。これは参照先の判定で、スクリプトの実行結果は調べない。タスク照会はWindowsのみ。
- `send-override` では環境名、手元の送信関連JSON、共通の送信設定2件の変更有無を確認する。環境名の存在だけで送信の許可・禁止は判断できない。

## 件数表と候補

- 区分表の次に候補表を置く。規則の5フォルダと `other-ai` は独自と差分、`settings-hook` と `claude-md` は独自だけ、プロジェクトの記憶は送信関連の独自だけを数える。`send-override` は総数と、そのうち独自・差分の件数を分ける。
- `skills/<名前>/` は分類別の件数、記憶はプロジェクト別の件数を表示する。個別の項目は `summary.json` で確認する。
- `~/.claude/` 直下で `.git` を持つフォルダは `repo-copy` に1件ずつ記録し、内部の走査を省く。比較元としての読み取りは行う。更新日はフォルダの更新日時をUTCの日付にしたもの。古い順に最大20件を表示する。`--roots` の指示ファイルには親を順に調べて `inGitTree` を付ける。
- 定期タスクはUTF-8またはShift_JISのCSVを1行ずつ読む。繰り返す見出しを飛ばし、末尾のタスク名が `Orgiast` で始まる行だけを調べる。引用符の閉じ忘れと列不足はその行だけ `error` にする。

## CLAUDE.md の比較元

比較元の `CLAUDE.md`、`.claude/CLAUDE.md`、`CLAUDE.md.template`、`ONBOARDING.md`、`docs/mission.md`、`rules/grobo-direct-work.md`、`tools/claude-md-*.md` を照合する。補足の `tools/claude-md-preferences.md` と `tools/claude-md-followup.md` も対象。

`config/rules-source-map.json` に比較元由来として登録された対象は、`tools/rules-canon.mjs` の `readRuleSource` で `RULES-MASTER.md` から復元した本文も使う。配布元の管理部分の中にある見出しも照合する。見出し行を含む節の改行をそろえ、末尾の空行を除いて比較する。どれかと一致すれば `common`、同じ見出しだけあれば `local-diff`、なければ `local-only`。

## 出力の制限

環境変数は名前だけ、権限は件数と既定モードだけ、TOMLは項目名だけを表示する。コマンドは実行パスやオプション名を残して引数の値を伏せる。メールアドレスや電話番号の候補も伏せる。要約には本文を載せない。

`*.env`、`*.pem`、`*.key`、`credentials*.json`、`token*.json`、名前に `secret` か `oauth` を含むファイルは存在とサイズだけを記録し、ハッシュも本文も出さない。保護対象は `protected-file` にまとめ、Markdownには件数だけを出す。`~/.claude/` 直下の `*.env` は、名前に `SEND`、`GATE`、`APPROV`、`BEEPER`、`CONTEXT`、`PREMISE` を含む変数だけを大文字・小文字を区別せず抽出する。`send-override` にはファイルと変数名の組を1回ずつ記録する。

退避は文書・スクリプトのテキストが対象。設定JSON・TOML、バイナリ、秘密鍵や認証情報の記述を検出した本文は除外する。代入値なども伏せるため完全復元用の複製には使えない。ホーム内は相対パスを保ち、外部の起点は `_external/起点のハッシュ/相対パス` に分ける。リンクやジャンクションはたどらない。自由記述は自動判定に限界があるため、共有前に内容を確認する。

## 9台で各1回実行する案（未実装）

1. 既存の定期報告 `tools/fleet-sheet-report.mjs` の `main()` で、ラベル確定後、通常報告の成功時に専用処理を追加する。`--dry-run` は除外。既存の配布に調査回の識別子・対象ラベル・期限を載せる。対象外や期限切れなら何もしない。
2. 各PCで調査回とラベルごとに排他を取り、専用の出力先に `--pc` と `--out` を指定して実行する。`--with-bodies` は付けない。生成済みなら再走査せず、未送信の `summary.json` だけを再利用する。通常報告の成否と分けて記録する。
3. 報告側の `post()` から専用の種類で送る。`gas/fleet-status-sheet/WebApp.gs` の `doPost` で既存の認証後に `handlers` へ受け口を追加する。対象・期限・サイズ・項目を検証し、会社の非公開ドライブの `local-rules-inventory/調査回/PCラベル/summary.json` に保存する。重複は同じファイルIDで処理し、保存確認後にPC側へ完了を記録する。シートには調査回・ラベル・受領日時だけを残す。
4. `tools/fleet-status.mjs` の対応表と受領済みラベルを突き合わせる。`tools/fleet-beacon.mjs` の最終報告も参照し、未受領と端末停止を区別する。9台の受領か期限で終了する。

`tools/fleet-directive-send.mjs` は指令をリポジトリへ載せる仕組みなので、結果の置き場にしない。`tools/fleet-task-runner.mjs` の `runReadOnlyTask` には固定点検の分岐があるが、対象外の依頼は `fleet-agent.mjs` のプロンプト実行に進む。今回は定期報告側に固定処理を置く。本文の保管場所は各PCと会社の非公開ドライブだけに限定し、公開リポジトリには置かない。

## 次の段階に必要な道具

- 退避前後のハッシュ照合、除外・伏せ字の一覧、アクセス制御、復元試験。
- 9台の重複と矛盾の照合、管理者レビュー、共通側への反映と配布後の再点検。
- 削除候補のプレビュー、退避済み・配布済み・元ファイル未変更の再確認、承認、段階的な削除と復元手順。
