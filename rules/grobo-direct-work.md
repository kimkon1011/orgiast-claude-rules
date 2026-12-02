# グロボ直接作業ルール

グロボ（指示側AI）が担当PCで直接実行してよい作業は次の2種類だけ。

## 許可される作業

1. **claude -p 起動の1コマンド**（run-cc.ps1 経由を含む）
   - 既定モデルは `sonnet`。
   - `opus` を使用する場合は `-ModelReason` に10文字以上の理由を必須とする。
   - モデルポリシー違反は起動前に STATUS-LAUNCH.txt に記録され exit 2 で終了する。

2. **REPORT.md / DONE.txt / PROGRESS.md を読む1コマンド**
   - `Get-Content`（PowerShell）、`cat` / `type`（Unix/CMD）のみ許可。
   - 対象ファイル名の末尾が `REPORT.md` / `DONE.txt` / `PROGRESS.md` であること。

## 禁止される作業

- 複合コマンド（`;` `&&` `|` で複数コマンドを連結）全て違反。
- 進捗確認でログ・記録・履歴を直接読む行為（以下参照）。
- 上記2種以外のあらゆるコマンド実行。

## ログと検査

- `cc-launcher-audit.mjs --root <path>`: 既存 run-cc*.ps1 の opus 固定を検出する。
- `cc-model-usage-daily.mjs --file <jsonl> --date <date>`: モデル使用の日次集計。
- `grobo-direct-check.mjs --file <path> | --date <date>`: グロボ直接コマンドの違反検査。違反0で PASS。

## 再発事例

| 日付 | 事象 | 対策 |
|------|------|------|
| 2026-11-28 | 999 の claude -p が --model opus だった（理由なし） | cc-launcher-audit で opus 固定を検出、テンプレートで理由なし opus を拒否 |
| 2026-11-28 | 999 の FAX テストで複合機履歴・ログを直接読んだ | grobo-direct-check の違反検出でブロック |
| 2026-11-28 | 神原さん件で 000 の記録を直接読んだ | grobo-direct-check の違反検出対象 |
| 2026-11-29〜30 | グロボが 000 で直接実行を繰り返した（11/29 は観測できた分だけで33件以上、11/30 は 0:39〜1:51 で148件。読み取り（社保フォルダ・LINE巡回タスク一覧・comms-hub.json）に加え、削除・プロセス停止・フォルダ作成も含む）。grobo-direct-check の入力ファイルを作る仕組みが無く、検査が空回りしていた | イベントログから毎時自動で数える `grobo-direct-exec-audit`（下記）を全PCに入れ、朝報と kim-inbox に載せる（GB-230） |

## 読み取りだけでも違反（kim 2026-11-30・GB-230）

- **グロボの直接実行は、読み取りだけでも違反。例外は金さんが『急ぎ』と言った依頼だけ。グロボが自分の判断で軽い・急ぎ扱いにしない。**
- 「すぐ答えたい」「読むだけだから軽い」「状況確認だけ」は例外にならない。状況確認は担当PCの Claude Code に `claude -p` で頼み、REPORT.md / DONE.txt / PROGRESS.md を読む1コマンドで受け取る。
- 起動の準備（フォルダ作成・prompt.txt の書き込み・STATUS-LAUNCH.txt / PID.txt / claude.log の確認・プロセス停止）を別コマンドに分けると、その分は違反として数える。
- 『急ぎ』の例外は、金さんの発言を各PCの Claude Code が確かめて `~/.claude/grobo-direct/urgent-approvals.jsonl` に1行足したときだけ効く。形は `{"from":ISO,"to":ISO,"approvedBy":"kim","kimQuote":"<金さんの発言そのまま。『急ぎ』を含む>","source":"<発言の所在>"}`。期間は最長60分。グロボ自身は書かない。例外の実行も件数には数え、報告では「例外(急ぎ)」と分けて書く。

## 検知と報告（GB-230）

- 各PCのタスク `OrgiastGroboDirectExecAudit`（毎時 :47）が、PowerShell 7 のイベントログ（`PowerShellCore/Operational` ID 4104）と `%TEMP%\ps-script-*.ps1` の残りからグロボ（Grok Bot）のリモート実行を数える。結果は `~/.claude/grobo-direct/<日付>.json` に積み上げ、Drive の `claude-pace/grobo-direct-<PC>.json` へ上げる。コマンド本文は秘密を伏せて記録し、Drive には先頭行だけを上げる。
- 起動（`claude -p` / run-cc*.ps1）と REPORT.md / DONE.txt / PROGRESS.md 読みの1コマンドは違反に数えない。Cursor エディタなど、同じ実行ラッパーを使う他のツールの実行も数えない。
- 朝報（claude-pace-report、毎朝 07:30）の冒頭に「グロボ直接実行（検知）」節を出す。0件の日は「0件」、違反や検知停止（記録が26時間以上ない・タスク無効・ファイルなし）があれば冒頭に⚠️を出す。朝報は kim-inbox にも届く。
- イベントログは 15MB の上書き式で、グロボが多く動く日は数時間で古い記録が消える。毎時の記録で取りこぼしを防いでいる。タスクを止めない。
- 手で数えるとき: `node tools/grobo-direct-exec-audit.mjs scan --since YYYY-MM-DD`。

## 各PCの Claude Code が痕跡を見つけたとき

1. セッションを始めたときと報告を書く前に、`node tools/grobo-direct-exec-audit.mjs morning-line` を実行する（前日分。今日分は `--date <今日>`）。
2. 違反が1件以上、または「検知が止まっています」が出たら、次の報告（対話はセッションの最後のメッセージ、無人は kim-inbox）に「グロボ直接実行の痕跡: 日付・件数（例外(急ぎ) は別に）・先頭行3件」を書いて指摘する。0件なら書かない。
3. 自分で消さない・直さない。グロボへ直接連絡しない（報告経路は kim への報告だけ）。検知が止まっていたら `tools/register-grobo-direct-exec-audit.ps1` で登録し直し、直したことも報告に書く。
## 実行前ゲート

入口: `node tools/grobo-exec-gate.mjs --command "<command>"`。許可・例外は RULES-MASTER「グロボの直接実行」を参照。`~/.claude/grobo-urgent.json` は金さんの「急ぎ」発言を受けてのみ作り、60分で自動失効する。グロボの実行ランタイム配線は確認できた入口にだけ追加する。
