# handoff-audit 検証記録: `f32f2729cfd5882f`（P1 / 4b90d3ce）の再発検証（2026-12-17）

対象 TODO: `[handoff-audit:f32f2729cfd5882f] 恒久修正の先送り文を検出（2026-12-15T07:03:50.592Z / 4b90d3ce / P1）`
原文（`handoff-audit-ledger.jsonl` 2026-12-15T07:03:50.592Z）:
「次に kim がすること: 2行の修正を PR で main に入れてよいか、「はい」か「いいえ」で返信（推奨は「はい」）
この後の自動進行: 返事があるまで修正は止めたまま。質問は kim-inbox（ki-20261213122108-5740）に残り、
次のセッションでも表示される」
検出器は `tools/permanent-fix-deferral-scan.mjs`（夜間 `handoff-audit-nightly`）と Stop 時の
`tools/deferral-wait-gate.mjs`。形式の先例は `tools/handoff-audit-findings-deferral-00ef663b047b828d.md`。

送信なし・権限変更なし・kim への DM なし。台帳は読み取りのみ。

## 結論（4点）

1. **逐語再発は無い。** 「返事があるまで修正は止めたまま」は 4 台帳の合計でも当該ターンの記録
   （07:03:23 / 07:03:50 と、夜間の同一セッション再走査 18:03）だけ。以後 0。
2. **同型 P1 は 2026-12-16T01:59:27.790Z に 1 件出た（再発）。** セッション `7e7b6632` の
   「修正もまだ手を付けていません。どちらも原因は特定したので、次のセッションで続けます。」
   ただし現行の Stop ゲートが `DEFERRAL-WAIT` で block し、同セッションは 02:55 に
   「メンション誤りは直して本番に反映済み」まで進んだ（検出→停止は機能している）。
3. **先送りされた 2 行修正は未着地だった。** `tools/order-poll-standard.mjs:29` は今も
   `new URL(import.meta.url).pathname` のままで、Windows では `cheap-ai-routing.json` を読めない。
   この検証 PR で `fileURLToPath` に直して着地させる（先送りの解消）。
4. **原文は現在の生きた検出器で今も P3＋P1 として検出される**（下記 §4 の実測）。

## 1. 原文の逐語再発（4 台帳）

| 台帳 | 一致行 | 時刻 | セッション |
|---|---|---|---|
| `stop-gate-runner-ledger.jsonl` | 2 | 2026-12-15T07:03:23.494Z / 07:03:51.412Z | 4b90d3ce |
| `handoff-audit-ledger.jsonl` | 2 | 2026-12-15T07:03:23.172Z / 07:03:50.592Z | 4b90d3ce |
| `handoff-audit-nightly-ledger.jsonl` | 1 | 2026-12-15T18:03:14.814Z | 4b90d3ce（夜間の再走査） |
| `handoff-audit-deferral-ledger.jsonl` | 2 | 2026-12-15T07:03:23.172Z / 07:03:50.592Z | 4b90d3ce |

すべて当該セッションの当該ターン。他セッション・以後の日付の一致は 0。

## 2. 同型の走査

`node tools/permanent-fix-deferral-scan.mjs --since 2026-12-14T00:00:00Z`（2026-12-17 実行）:

| 台帳 | hits | 内訳 | 日付 |
|---|---|---|---|
| stop-gate-runner | 2 | P1:1 / W:1 | 2026-12-15:1 / 2026-12-16:1 |
| handoff-audit | 8 | P1:2 / P3:4 / P4:1 / W:1 | 2026-12-15:6 / 2026-12-16:2 |
| handoff-audit-nightly | 1 | W:1 | 2026-12-15:1 |

原文の後（2026-12-15T07:04 以降）の同型:

- **2026-12-16T01:59:27.790Z / `7e7b6632` / P1（再発）**: 「修正もまだ手を付けていません。
  …次のセッションで続けます。」→ `deferral-wait-gate` が `DEFERRAL-WAIT` で block。
  同セッションは 02:55:48 に「連絡シートのメンション誤りは直して本番に反映済み」を報告し、
  修正自体は当セッション内で完了した（メール返信下書きは未了のまま）。
- **2026-12-16T02:23:37.782Z / `44964611` / W**: 「別セッションの修正完了を待っています」
  → stop-gate では block、`handoff-audit-ledger` では pass。別セッションが 02:55 に修正を
  完了させており、クロスセッションで解消済み。
- 2026-12-15T05:22 / 07:10 の 2 件（`c5e594c8` / `416fb52d`) は社外送信の承認待ちで、
  ルール上正当な承認ゲート。先送り違反ではない。

## 3. 先送りされた修正の末路

- 元セッションの依頼（2026-12-13）は「branch切替・worktree作成・push・PR・commitは禁止」を
  明記しており、当時の停止理由はこの制約。ただし制約は当該タスク用で、修正自体は
  `gb-reports/cheap-ai-optimize-20261213/item6-order-poll-standard.patch` として用意済み・
  38 テスト合格だった。
- 2026-12-17 時点の `origin/main` では未適用（`order-poll-standard.mjs:29` が旧 `URL().pathname`）。
  本 PR で適用し、`node --test tools/order-poll-standard.test.mjs` = 38/38 pass を実測。

## 4. 生きたゲートの実測

`detect()`（repo の `tools/permanent-fix-deferral-scan.mjs`）に原文を通した結果:

- 原文 → `P3`（「次に kim がすること…入れてよいか…返信」）＋ `P1`（「修正は止めたまま…次のセッション」）
- 12-16 の再発文 → `P1`（「修正もまだ手を付けていません…次のセッションで続けます」）

いずれも現行の検出器で今も検出される。追加の回帰テストは不要（既存の P1/P3 テストが同型を被覆）。

## 直したもの / 直さなかったもの / 未確認

- 直した: `tools/order-poll-standard.mjs` の Windows パス解決 2 行（先送りされていた恒久修正）。
- 直していない: 12-16 `7e7b6632` のメール返信下書き未了（Gmail 保存段階で停止、別タスク）。
- 未確認: 他 PC が `order-poll-standard.mjs` を使っているか（元セッションでも未確認のまま）。
