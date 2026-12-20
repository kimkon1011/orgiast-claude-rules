---
name: project-rebooth-interview-articles-pending
description: 2026-10-28 kim依頼「メディカルアーツ様(鈴木様)・グリーンエナジー様の打合せ録画から Reブース お客様インタビュー記事＋掲載打診文＋スキル化」。10/29 00:15 にタスクスケジューラで Fable 5.1 監督の claude -p を自動起動
metadata:
  node_type: memory
  type: project
  originSessionId: 98761ca8-a9ca-488c-a37f-e47ee8548996
  modified: 2026-10-28T08:43:30.649Z
---

2026-10-28 kim 依頼。週次枠のリセット（10/28 23:59 JST）後の夜間に Fable 5.1 で設計するよう指示があった。

- 起動: タスクスケジューラ `OrgiastReboothInterview20261029`（1回限り、2026-10-29 00:15、終了後に自分自身を削除）→ `C:\Users\uers\.claude\deferred\rebooth-interview-20261029\run.ps1` → `claude -p --model claude-fable-5-1`。指示書は同じフォルダの prompt.md。
- 成果物: 記事2本（Google Doc）、seisaku-team@ の下書き2通、`rebooth-customer-interview` スキル（converge で配布）、REPORT.md。完了したら kim に DM が届く。
- **外部への送信は kim の OK が出てから**（見本記事を初めてお客様に見せるため）。
- 失敗（exit≠0 または REPORT.md なし）の場合も notify-kim で DM が届く。

**Why:** 展示会ブースでゴミを出さない文化を広めるため、お客様の声を毎案件で集める（今後 Reブースの全案件で行う）。
**How to apply:** 朝に REPORT.md を読み、全文を kim に再掲して OK を取ってから送信する。完了したらこのファイルを消し、スキルを正本として残す。
