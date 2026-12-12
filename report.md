# REPORT — ユーザー指示ID 20261213-0630-018-tegus-delegate-recurrence

ユーザーから受けた依頼（購入・手配・支払い・調査）を相手へ横流しする文面を、送信の手前で止める
`user-task-delegation-gate` を新設し、`handback-guard` に配線した。
本レポートの出力はすべて監督(Claude)がこのPCで実行した実測値。

## 1. 変更ファイル

| ファイル | 種別 | 内容 |
|---|---|---|
| `tools/lib/user-task-delegation-gate.mjs` | 新規 | 本体。`OWN_TASK_VERBS` / `REQUEST_PATTERNS` / `COST_SHIFT_PATTERNS` / `findOwnTaskDelegation` / `checkUserTaskDelegation` / `assertNoUserTaskDelegation` / `formatUserTaskFindings` を export |
| `tools/lib/handback-patterns.mjs` | 新規 | `HUMAN_ONLY_TAG` / `HANDBACK_PATTERNS` / `hasHumanOnly` を切り出した共有モジュール。**循環 import の回避策** |
| `tools/lib/handback-guard.mjs` | 変更 | 上記を再エクスポート（既存 import 先 14 ファイルを壊さない）。`assertNoHandback` に `purpose` オプションを追加し、handback 判定の前に `assertNoUserTaskDelegation` を実行 |
| `tools/user-task-delegation-gate.mjs` | 新規 | 独立 CLI。`--file` 必須 / `--purpose` 任意 / `--json` 任意。`isEntry` + `export async function main(argv, deps)` の pre-send-reply-check 書式 |
| `tools/lib/user-task-delegation-gate.test.mjs` | 新規 | node:test 11 件 |

### 検知コード

- `OWN_TASK_DELEGATED` — 句点「。」（および改行）区切りの同一文に、調達・事務動詞（購入/注文/発注/手配/調達/取り寄せ/仕入れ/立替/立て替え/支払/予約/申込/申し込み/見積/比較/選定/調べ/検索/問い合わせ）と依頼表現が共存。依頼表現は `HANDBACK_PATTERNS` に `(していただけ|して(くださ|頂け))` / `お願い(します|いたします|致します|できます)` / `(して|を)もらえ(ます|ません)` を追加したもの。
- `COST_SHIFTED` — `ご?請求(して)?いただ` / `立て?替え?(て)?(いただ|もらえ|ていただ)` / `(ご)?負担(して)?いただ` / `お立替`。
- `TOPIC_MIXED` — `purpose` 指定時のみ。本文に purpose と無関係な調達・購入・支払い用件があり、purpose 自体にその動詞が無い場合。purpose 未指定なら検知しない。

`hasHumanOnly`（`[HUMAN-ONLY: 理由]`）があれば全免除で `ok:true`。`ORGIAST_USER_TASK_GATE=0` で無効化。
検知時は `Error`（`code: 'USER_TASK_DELEGATION_BLOCKED'`、`findings` 付き）。

### 循環 import の回避

`handback-guard` → `user-task-delegation-gate` の一方向 import にし、両者が必要とする
`HUMAN_ONLY_TAG` / `HANDBACK_PATTERNS` / `hasHumanOnly` は `handback-patterns.mjs` へ切り出した。
`handback-guard` からは互換のため再エクスポートしているので、既存の import 先は無変更で動く。

## 2. commit hash

```
79b4db83a test(gate): handback-guard への配線を検証し humanOnly 免除を揃える
a2c4a5f9d feat(gate): ユーザー依頼の横流しを止める user-task-delegation-gate
a20eb0266 fleet: add directive run-20261212-192046-4777 (#3897)   ← 着手時の呼び出し側 HEAD
```

作業は専用 worktree `C:\Users\kimko\.claude\wt-user-task-delegation-gate`
（ブランチ `fix/user-task-delegation-gate-20261213`）で行い、呼び出し側（nightly-repo の detached HEAD、
着手時 a20eb0266）へは `git merge --ff-only 79b4db83a` で反映した。強制 reset は行っていない。
nightly-repo に未コミットの変更は着手時 0 件で、上書きしたユーザー変更は無い。
worktree 消失に備えて `origin/fix/user-task-delegation-gate-20261213` へ push 済み。

### git status（反映後）

```
## HEAD (no branch)
```

（このレポート自身は未コミット。理由は §4 参照）

## 3. 実行結果

### 3.1 `node --test tools/lib/user-task-delegation-gate.test.mjs` — exit 0

```
✔ 2026-12-13 の事故文（テグス購入の横流し＋費用の付け替え）を止める (6.9684ms)
✔ 残り資材の返却時期を聞く文面は通る (0.4318ms)
✔ AI が手配を済ませた結果だけを伝える文面は通る (0.4246ms)
✔ [HUMAN-ONLY] 付きの現物確認依頼は通る (0.2853ms)
✔ purpose と無関係な購入用件の混入は TOPIC_MIXED (0.5509ms)
✔ purpose にその動詞があれば TOPIC_MIXED にしない (0.2839ms)
✔ purpose 未指定なら TOPIC_MIXED は検知しない (0.2953ms)
✔ ORGIAST_USER_TASK_GATE=0 で無効 (0.2734ms)
✔ assertNoHandback 経由でも横流しを先に止める（HANDBACK_BLOCKED ではなく USER_TASK_DELEGATION_BLOCKED） (20.6981ms)
✔ assertNoHandback の purpose 省略時は TOPIC_MIXED を出さない（既存呼び出しを壊さない） (1.2958ms)
✔ [HUMAN-ONLY] 付きは assertNoHandback 経由でも通る (0.6323ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 227.2053
EXITCODE=0
```

### 3.2 `node --test tools/lib/handback-guard.test.mjs`（既存テスト）— exit 0

```
✔ 2026-11-26 22:55 の文面を止める (12.9702ms)
✔ 2026-11-24 の文面を止める (5.0739ms)
✔ 結果だけ伝える文面は通す (3.5795ms)
✔ HUMAN-ONLY タグ付きは通し、タグは外せる (6.2534ms)
✔ ORGIAST_HANDBACK_GUARD=0 で無効 (0.5242ms)
ℹ tests 5
ℹ suites 0
ℹ pass 5
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 283.2822
EXITCODE=0
```

### 3.3 周辺の回帰（指定外・念のため実行）

`delegation-handback-detector.test.mjs` + `tema-send-regression.test.mjs` + `tema-fix3-review.test.mjs`

```
ℹ tests 40
ℹ suites 0
ℹ pass 40
ℹ fail 0
```

### 3.4 CLI — 事故文面 exit 2

入力 `tmp-accident.txt`: `テグスを追加で購入していただけますでしょうか。費用はご請求いただければお支払いいたします。`

```
$ node tools/user-task-delegation-gate.mjs --file tmp-accident.txt
OWN_TASK_DELEGATED: テグスを追加で購入していただけますでしょうか
購入・手配・支払い・調査は AI が自分で行い、結果だけ伝える文面に直す。
COST_SHIFTED: 費用はご請求いただければお支払いいたします
費用は AI 側（会社）の経路で払い、相手に立て替え・請求をさせない文面に直す。
EXIT=2
```

### 3.5 CLI — 修正文面 exit 0

入力 `tmp-fixed.txt`: `テグスは当方で追加発注しました。12/16 に倉庫へ届く予定です。費用は当方で負担します。`

```
$ node tools/user-task-delegation-gate.mjs --file tmp-fixed.txt
ユーザー依頼の横流し検査: 合格
EXIT=0
```

### 3.6 CLI — `--purpose` + `--json`（TOPIC_MIXED）exit 2

入力: `返却の時期だけ教えてください。あわせてテグスの購入もお願いします。`

```
$ node tools/user-task-delegation-gate.mjs --file tmp-mixed.txt --purpose "残り資材の返却時期の確認" --json
{"ok":false,"findings":[{"code":"OWN_TASK_DELEGATED","sentence":"あわせてテグスの購入もお願いします","verb":"購入","request":"お願いします","fix":"購入・手配・支払い・調査は AI が自分で行い、結果だけ伝える文面に直す。"},{"code":"TOPIC_MIXED","sentence":"あわせてテグスの購入もお願いします","verb":"購入","purpose":"残り資材の返却時期の確認","fix":"この連絡の用件と無関係な調達・購入・支払いの依頼を本文から外し、AI 側で片付ける。"}]}
EXIT=2
```

## 4. 注意（判断が要る点）

- Windows のファイル名は大文字小文字を区別しないため、`nightly-repo\REPORT.md` は
  **git 管理下の `report.md`（Grok X Live Search 実装レポート）と同一実体**。
  指示どおりこの場所へ書いたので、`report.md` は未コミットの変更として差分に出る。
  旧内容は commit `79b4db83a` 時点の git 内に残っているため失われていない。
  commit するか、旧 `report.md` を復帰させる（`git checkout -- report.md`）かは kim の判断待ち。
- Claude API（@anthropic-ai/sdk / api.anthropic.com / claude-* モデル）は一切使っていない。
  本ゲートは正規表現のみで判定し、LLM 呼び出しは無い。
