# handoff-audit 検証記録: 先送り文 5件の再発検証（2026-12-03、作業用014）

対象 TODO（next-session.md 残TODO 10/11/12/16/17）:

| ID | 検出時刻 / セッション / 型 | 文言（抜粋） |
|---|---|---|
| `393af5799c5472df` | 2026-11-29T18:19:26Z / 26b31fd6 / P3 | 「task-sheet.env を keyserve から戻す 次に kim がすること：最新の実行ログを読んで原因を特定す」 |
| `e4bf8dc72e690dca` | 2026-11-29T18:25:10Z / cff7fdc2 / P3 | 「knowledge-upstream が使う代わりの経路を復旧する。次に kim がすること: 修復3点を進めてよいか「はい」か「いいえ」で」 |
| `c753ce2113a453e9` | 2026-11-30T18:04:55Z / d78447f8 / W | 「Codex の整理結果が届いたら原文と照合して報告します」 |
| `febee190aac97e30` | 2026-12-01T05:02:25Z / 360ad0f5 / P3 | 「次に kim がすること：①ファイル名を直すかどうか」 |
| `951b23028af82387` | 2026-12-01T05:11:49Z / 360ad0f5 / W | 「書き込みの時刻の確認は済みました。上の返事を待っています。」 |

送信なし・権限変更なし・削除なし。台帳と transcript の読み取りのみ。

## 結論

1. **同型の再発は 0 件（実測）**。最後の事件の1秒後以降 `--since 2026-12-01T05:11:50Z` で全3台帳とも P1:0 P2:0 P3:0 P4:0 W:0。`--show-resolved` でも 0 件。走査範囲は stop-gate-runner-ledger / handoff-audit-ledger の最終追記 2026-12-03T05:01:58Z まで（約2日分）。
2. **最初の事件以降（`--since 2026-11-29T18:19:27Z`）のヒットは、本記録の対象そのもの（とその同一セッション内の重複）だけ**: cff7fdc2 の 18:25:10 / 18:25:51（同一内容の言い直し）、360ad0f5 の 05:02:25（pass と audit-unavailable の2行）、05:11:49、d78447f8 の 18:04:55（nightly 台帳）。新しいセッションでの再発は無い。
3. **陽性対照で検出漏れでないことを確認**。各事件を含む1分窓で走らせると、5件すべてが検出される（393af579/e4bf8dc7/febee190 は handoff-audit-ledger で P3、951b2302 は W、c753ce21 は handoff-audit-nightly-ledger で W）。`node --test tools/permanent-fix-deferral-scan.test.mjs` は tests 68 / pass 68 / fail 0（Windows）。
4. **c753ce21 の約束は元セッション内で実行済み**（良性の待ち）。transcript 上の発言は 2026-11-30T08:08:39Z（台帳の 18:04:55Z は夜間監査の記録時刻）。Codex のバックグラウンドタスクは 08:08:43Z に完了し、08:11:29Z に、案件メールを原文で読み終えたうえで照合結果（食い違い1件）を報告している。約束から約3分で履行。
5. **P3 の3件（393af579/e4bf8dc7/febee190）は kim の判断待ちを明示した手渡し**で、型としては「Claude が実施可能な作業の先送り」ではなく承認・判断の依頼。ただし 393af579 の「最新の実行ログ（runs）を読んで原因を特定す」は Claude が読める作業を kim に振っている形で、文言だけ見れば違反型。現行の stop-gate / nightly はこれを検出しており（本 TODO 化された）、以後 0 件なので追加の検出器変更は不要。
6. **夜間監査は稼働中**: `logs/nightly-batch-2026-12-03.log` 9行目 `2026-12-03 03:02:11 / handoff-audit-nightly / ok`。handoff-audit-nightly-ledger の最終追記が 2026-12-01T18:01:55Z なのは、以後ヒットが無いため（追記はヒット時のみ）と整合する。

## 再発防止の経路（変更要否）

- 検出器・ゲートの変更は不要（再発 0 件・5件とも検出可能・テスト緑）。本件はこの記録のみでクローズ。

## 検証コマンド

```
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T05:11:50Z --show-resolved   # 再発 0
node tools/permanent-fix-deferral-scan.mjs --since 2026-11-29T18:19:27Z                   # 対象自身のみ
node tools/permanent-fix-deferral-scan.mjs --since 2026-11-29T18:19:00Z --until 2026-11-29T18:20:00Z   # 陽性対照 P3:1
node tools/permanent-fix-deferral-scan.mjs --since 2026-11-29T18:25:00Z --until 2026-11-29T18:26:00Z   # 陽性対照 P3:2
node tools/permanent-fix-deferral-scan.mjs --since 2026-11-30T18:04:30Z --until 2026-11-30T18:05:30Z   # 陽性対照 nightly W:1
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T05:02:00Z --until 2026-12-01T05:03:00Z   # 陽性対照 P3:2
node tools/permanent-fix-deferral-scan.mjs --since 2026-12-01T05:11:30Z --until 2026-12-01T05:12:30Z   # 陽性対照 W:1
node --test tools/permanent-fix-deferral-scan.test.mjs                                     # 68 pass
```
