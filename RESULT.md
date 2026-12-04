# lost-prompt-scan 調査・修正結果

## 真因（1文）

`lost-prompt-scan` が transcript の通常 `user` 行だけを照合し、背景タスク通知が保存される `attachment.prompt` を無視したうえ、通常入力でも transcript 行が UserPromptSubmit journal より数秒先に記録される時刻差を許容していなかったため、実際に届いて assistant が応答した入力を「未達」と誤検知していた。

## 実装・起動経路と修正前の判定条件

- 実装: `tools/lost-prompt-scan.mjs`
- 登録: `tools/register-lost-prompt-scan-task.mjs`
- 実タスク: `OrgiastLostPromptScan`。`wscript.exe //nologo C:\Users\kimko\.claude\tools\run-hidden.vbs C:\Program Files\nodejs\node.exe C:\Users\kimko\.claude\nightly-repo\tools\lost-prompt-scan.mjs` を1時間ごとに実行（開始 2026-11-20 11:07:52、10分上限、確認日 2026-12-05）。
- 入力: `C:\Users\kimko\.claude\prompt-journal\YYYY-MM-DD.jsonl` と、journal の `transcript_path` および `C:\Users\kimko\.claude\projects\*\<sessionId>.jsonl`。
- 修正前の未達条件: journal の同一 session・同一正規化本文の各出現に対し、transcript の `type:user`（sidechain/meta/tool_result を除外）に同文面かつ journal 時刻以降の未使用出現が無く、2分の grace を過ぎ、`handled` marker が無いこと。
- `pendingOnly` の場合は2分経過の代わりに `pending` marker を条件とする。
- 修正後: `attachment.prompt` も配達済みとして数え、通常 user 行は transcript/journal の30秒以内の時刻差を許容する。背景通知の attachment は task ID を含む完全一致本文なので時刻にかかわらず1対1で対応させる。
- inbox は prompt ごとの pending marker を維持しつつ、表示通知を `lost-prompt-day:<YYYY-MM-DD>` の1日1件に集約し、再走査時は同じ項目を更新する。最大10セッションを表示し、超過分は件数だけ示す。

## source=lost-prompt-scan の作成日別件数

既存 `C:\Users\kimko\.claude\kim-inbox\*.json` を読み取り専用で集計した。既存項目の削除・answer・status変更はしていない。

| 日付 | 件数 |
|---|---:|
| 2026-11-25 | 42 |
| 2026-11-26 | 37 |
| 2026-11-27 | 63 |
| 2026-11-28 | 58 |
| 2026-11-29 | 30 |
| 2026-11-30 | 27 |
| 2026-12-01 | 3 |
| 2026-12-02 | 6 |
| 2026-12-03 | 0 |
| 2026-12-04 | 69 |
| 2026-12-05 | 0 |

## 代表5件の実データ判定

5件とも誤検知。journal の背景通知と完全一致する `attachment.prompt` が transcript にあり、その後に assistant 行がある。修正後の `findLostPrompts` では各代表 session の該当通知が検知対象から外れることを実データで再確認した。

| sessionId / task | 判定 | journal 根拠 | transcript 根拠 |
|---|---|---|---|
| `1fc5abb9-55af-48bf-a6ec-09d6c187d420` / `b6qjqmjvu` | 誤検知 | `prompt-journal/2026-12-04.jsonl:28`、10:01:20.838 JST | `projects/C--Users-kimko/1fc...jsonl:4` に同じ attachment、`:8` に assistant 応答 |
| `708972d2-db34-4e30-bfdb-1b69bcdb4bfb` / `b3ywjvm8o` | 誤検知 | 同 journal `:17`、10:45:00.184 JST | `projects/D--wt-streak-watch/708...jsonl:185` に同じ attachment、`:189` に assistant 応答 |
| `078f2d82-f6e5-431d-bfc5-cb200db8c5ee` / `bvfdad30o` | 誤検知 | 同 journal `:23`、10:46:59.862 JST | `projects/C--Users-kimko-gb-reports-t1619u-sato-claude-limit-1203/078...jsonl:230` に同じ attachment、`:238` に assistant 応答 |
| `85748d7d-09bf-47f0-b5f9-5cf22f78dcff` / `bq03pguue` | 誤検知 | 同 journal `:32`、11:04:02.124 JST | `projects/C--Users-kimko--claude-nightly-repo/857...jsonl:350` に同じ attachment、`:355` に assistant 応答 |
| `b4596af6-7c07-415a-b0aa-2ad846bb991c` / `bs7ofwqjt` | 誤検知 | 同 journal `:64`、15:40:21.762 JST | `projects/C--Users-kimko-gb-reports-japanese-only-rule-1203/b45...jsonl:209` に同じ attachment、`:220` に assistant 応答 |

注: 1件目の同 session には別 task `bh0v5j2yj` もあり、その通知は該当 transcript に完全一致 attachment が無いため、今回の代表判定は実物が確認できた `b6qjqmjvu` に限定した。

## 変更ファイル

- `tools/lost-prompt-scan.mjs`
- `tools/lost-prompt-scan.test.mjs`
- `tools/kim-inbox-session-dedupe.test.mjs`
- `RESULT.md`

## テスト

1. `node --test tools/lost-prompt-scan.test.mjs`
   - 終了コード: 0
   - 8 pass / 0 fail / 0 skip
2. `node --test tools/kim-inbox-session-dedupe.test.mjs`
   - 終了コード: 0
   - 2 pass / 0 fail / 0 skip
3. 併合実行: `node --test tools/lost-prompt-scan.test.mjs tools/kim-inbox-session-dedupe.test.mjs`
   - 終了コード: 0
   - 10 pass / 0 fail / 0 skip

追加した回帰テストは、(a) transcript の queued-command attachment に届いた背景通知を未達にしない、(b) transcript に本当に存在しない通常プロンプトは引き続き未達にする、(c) 複数 session の未達を日単位の inbox 1件へ集約する、の3点を assert する。

## 未確認のまま残した点

- 2026-12-04 の既存69 inbox 項目すべてについて個別に真偽判定はしていない（指定された代表5件は実物確認済み）。既存項目は削除・answer していない。
- `1fc5abb9-55af-48bf-a6ec-09d6c187d420` の別 task `bh0v5j2yj` は transcript 内に完全一致 attachment を確認できず、本物の未達か、別 transcript/保存形式かは未確認。
- 実タスクは確認時点で `Running`、Last Result `267009` だった。依頼の禁止事項に従い、停止・再起動・無効化はしていないため、その実行中インスタンスがいつ終了するかは未確認。
