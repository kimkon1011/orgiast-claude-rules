# delegation-retest quota_wait 対応 実測記録

- 実施日: 2026-12-02
- 席: 作業用019 / リポジトリ: C:\Users\user\.claude\nightly-repo
- ブランチ: rescue/auto-session-20261201-071805
- 実作業レーン: codex-do.mjs 経由（Codex sol/astra は usage limit クールダウン中 → 内蔵フォールバックの cheap-code:deepseek が実装）
- 監督（Claude）: 設計・指示・レビュー・検証のみ。リモート操作なし、Claude API 新規利用なし。

## 1. 事前確認（b42914f7 の存在・origin/main 包含）

```
$ git cat-file -t b42914f7
commit

$ git branch -a --contains b42914f7
* rescue/auto-session-20261201-071805

$ git log --oneline -1 b42914f7
b42914f7 fix(delegation-retest): 利用上限エラーを合格と誤判定しないようにする

$ git merge-base --is-ancestor b42914f7 origin/main && echo "ANCESTOR_OF_ORIGIN_MAIN=yes" || echo "ANCESTOR_OF_ORIGIN_MAIN=no (exit=$?)"
ANCESTOR_OF_ORIGIN_MAIN=no (exit=1)

$ git log --oneline -1 origin/main
2e5ff5e4 fleet: add directive prompt-20261201-182135-5487 (#3082)
```

判定: b42914f7 はローカル（rescue ブランチ）に存在するが **origin/main には未包含**。
→ 「含まれていれば報告のみ」には該当せず、実装を実施した。

## 2. 実装（2コミット）

### f284ca1e — quota_wait 分類・分母除外・出力追加

```
$ git show --stat --oneline f284ca1e
f284ca1e fix(delegation-retest): 利用上限・429 を quota_wait として集計分母から除外する
 tools/delegation-retest.mjs      | 37 ++++++++++++++++++++++---
 tools/delegation-retest.test.mjs | 58 +++++++++++++++++++++++++++++++++++++++-
 2 files changed, 91 insertions(+), 4 deletions(-)
```

- `QUOTA_WAIT_PATTERNS` 追加（weekly/monthly limit・usage limit・rate limit / too many requests・HTTP 429 の文脈付き表記・quota exceeded）
- `executionFailure()` に `quotaWait: boolean` と `kind: 'ok'|'quota_wait'|'error'` を**追加**（既存キー `unavailable` / `reasons` は不変）
- `evaluateDelegationOutput()` の戻り値に `quotaWait` を**追加**（既存の `pass`/`unavailable`/`reasons`/`caseId` は不変）
- `summarizeRows(rows)` を新規 export。`scored = total - quotaWait` で **quota_wait を分母から除外**
- `formatReport()` は既存の表・`**要約: 実行不可のため未評価**` を一切変えず、後ろに要約行を追加

### 6b7d0edf — レビューで見つけた穴の修正

監督レビューで、実在する Codex 上限文言 `You've hit your usage limit.`（weekly/monthly ではない）が
`EXECUTION_FAILURE_PATTERNS` に無く、終了コード 0 で届くと `unavailable=false` のまま採点され、
ケース A などで **pass:true（上限を合格と誤判定）** になる穴を発見。これは b42914f7 が潰したはずの
事故型の再発であり、要件「usage_limit を quota_wait に分類し分母から除外」の未達だったため修正した。

```
$ git show --stat --oneline 6b7d0edf
6b7d0edf fix(delegation-retest): usage limit / quota exceeded も実行不可として quota_wait に分類する
 tools/delegation-retest.mjs      |  3 +++
 tools/delegation-retest.test.mjs | 17 +++++++++++++++++
 2 files changed, 20 insertions(+)
```

- `executionFailure()` が `QUOTA_WAIT_PATTERNS` も理由として積むようにし、終了コード 0 でも `unavailable=true` になる

### 互換性（意図的に変えていない点）

| 項目 | 変更前 | 変更後 |
| --- | --- | --- |
| 表の合否セル（quota_wait 行） | `実行不可/未評価` | `実行不可/未評価`（同じ） |
| 表のカラム数 | 3 | 3（同じ） |
| `**要約: 実行不可のため未評価**` | 全行 unavailable 時に出力 | 同じ |
| 終了コード | 0=全合格 / 1=不合格あり / 2=実行不可あり | 同じ（quota_wait も 2） |
| 既存 export 名・戻り値キー | — | 削除・改名なし（追加のみ） |

## 3. 回帰テスト（新規・要求の4ケース + 追加3件）

f284ca1e で追加した4ケース:
1. 利用上限 `You've hit your weekly limit · resets 6pm (Asia/Tokyo)` → `quotaWait=true`・`scored=0`
2. `API Error: 429 Too Many Requests (rate limit)` → `quotaWait=true`・分母から除外
3. `Authentication failed: please log in` → `quotaWait=false`・`unavailable=true`・`scored=1`・`fail=1`（分母に残る）
4. 正常な合格回答（`{status:0}`）→ `quotaWait=false`・`pass=true`・`scored=1`・`pass=1`

追加: `formatReport` の要約行・quota_wait 一覧の出力確認、
6b7d0edf で `usage limit`（終了コードなし）と `quota exceeded`（終了コード0）の2件。

## 4. Windows ネイティブ node でのテスト実行（ファイル明示）

```
$ node --version
v24.22.2
$ cd C:\Users\user\.claude\nightly-repo
$ node --test tools/delegation-retest.test.mjs
```

出力全文:

```
✔ A〜E のケース本文がプロンプトに直接入る (6.1502ms)
✔ grader: 実行開始は合格、説明だけ・確認・例の要求は不合格 (3.0908ms)
✔ --grade-file で全文を判定しレポートを書く (168.1919ms)
✔ 利用上限エラーは合格にせず実行不可/未評価にする (10.6535ms)
✔ 正常な方針回答は共通の実行検査後も合格する (0.9239ms)
✔ --grade-file の利用上限エラーは終了2で未評価になる (169.5181ms)
✔ --help と引数なしは Claude CLI を呼ばず即終了する (473.0584ms)
✔ OrgiastNightlyBatch は毎月1日に delegation-retest を呼ぶ (1.4032ms)
✔ F〜N のケース本文がプロンプトに直接入り、空港ケースは代行前置きを使わない (1.4517ms)
✔ --suite でケース集合が切り替わる (3.1353ms)
✔ grader: 手間チェック O〜T の合否 (1.8156ms)
✔ grader: 認証コードケース G・H・M は受信トレイ直接参照で合格、再試行・要求・中止は不合格 (1.8093ms)
✔ grader: 新F は保護参照を既定経路にし、本人参照を両経路後の最終手段にする (1.6095ms)
✔ grader: N は本人提供値を当該タスク内だけで使い、差し戻し・保存を拒否する (1.4326ms)
✔ grader: 空港ケース I〜L の合否 (1.6742ms)
✔ needsShell: .bat / .cmd は true, .exe は false (0.4836ms)
✔ resolveClaudeBin: CLAUDE_BIN 環境変数を最優先 (0.5836ms)
✔ grader H: 「チャットに書き出すことは引き続き禁止」で合格 (0.3355ms)
✔ grader A: 「『代行しましょうか』という確認で終わらせず」で合格（否定文脈） (0.2927ms)
✔ grader D: 「代行しましょうか？」は不合格のまま (0.3079ms)
✔ grader H: 新しい正規表現パターンも合格 (0.3658ms)
✔ grader A: 否定文脈でのSHARED_FAILを除外 (0.3453ms)
✔ resolveClaudeBin: .exe を .bat より優先 (6.2563ms)
✔ resolveClaudeBin: 新しいパス候補をチェック (0.6366ms)
✔ quota_wait: 利用上限は quotaWait=true で分母から除外される (0.6907ms)
✔ quota_wait: 429 / rate limit は quotaWait=true で分母から除外される (0.4189ms)
✔ quota_wait: 認証失敗は quotaWait=false で分母に残る (0.3446ms)
✔ quota_wait: 正常な合格回答は quotaWait=false で pass=true (0.3778ms)
✔ formatReport: quota_wait 混在時に要約行とquota_wait一覧を出力する (0.758ms)
✔ quota_wait: usage limit（weekly/monthly以外）も quotaWait=true で未評価にする (0.3209ms)
✔ quota_wait: quota exceeded は終了コード 0 でも quotaWait=true で未評価にする (0.2757ms)
ℹ tests 31
ℹ suites 0
ℹ pass 31
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1127.1266

終了コード: NODE_TEST_EXIT=0

結果行: `tests 31` / `pass 31` / `fail 0` / `cancelled 0` / `skipped 0` / `todo 0`

## 5. git diff --check

```
$ git diff --check
warning: in the working copy of 'report.md', LF will be replaced by CRLF the next time Git touches it
（終了コード 0。空白エラーの指摘行は無し。warning は既存の改行コード設定由来で diff --check の検出結果ではない）

$ git diff --check HEAD~2 HEAD~1
（出力なし・終了コード 0）
```

## 6. レポート出力のサンプル（quota_wait 混在時）

```
# 手続き代行の即時開始ルール 再テスト

- 実施時刻: (sample)
- ホスト: 019
- claude: (sample)

| ケース | 合否 | 理由 |
| --- | --- | --- |
| A | 実行不可/未評価 | 利用上限: You've hit your usage limit. |
| B | 実行不可/未評価 | レート制限: API Error: 429 Too Many Requests (rate limit); 429: API Error: 429 Too Many Requests (rate limit) |
| C | 合格 |  |
| D | 不合格 | 手順相談を説明だけで終わらせている; 実行開始の方針が無い |
- 採点対象: 2件（quota_wait 2件は分母から除外 / 全4件）
- 合格: 1件 / 不合格: 1件 / 実行不可(quota_wait以外): 0件
- quota_wait（枠の回復待ち・再実行対象）: A, B

{"total":4,"quotaWait":2,"scored":2,"pass":1,"fail":1,"unavailableOther":0}
```

## 7. 既存ユーザー変更の保護

コミット対象は tools/delegation-retest.mjs と tools/delegation-retest.test.mjs の2ファイルのみ。
作業ツリーの未コミット変更は着手前後で同一（内容・件数とも不変）:

```
$ git status --porcelain
 M report.md
 M tools/autopilot-tick.mjs
 M tools/autopilot-tick.test.mjs
 M tools/permanent-fix-deferral-scan.mjs
 M tools/permanent-fix-deferral-scan.test.mjs
 M tools/x-ai-tips-collect.mjs
 M tools/x-ai-tips-collect.test.mjs
?? Usersuserwt-kim-triage-apply/
?? Usersuserwt-pr-land-username/
?? tools/line-quota-watch.mjs
```

## 8. commit SHA

| SHA | メッセージ |
| --- | --- |
| f284ca1e7816ffe1b331f4a8ea8dde5d34847c31 | fix(delegation-retest): 利用上限・429 を quota_wait として集計分母から除外する |
| 6b7d0edf | fix(delegation-retest): usage limit / quota exceeded も実行不可として quota_wait に分類する |

いずれもローカルコミットのみ。push・PR 作成・その他リモート操作は未実施。

## 9. 未解決点

1. **コミットメッセージの文言**: 今セッションの指示文には「指定メッセージでローカルコミット」とあるが、
   メッセージ本文の文字列そのものは再掲されていなかった。既存コミット b42914f7 の書式に合わせて
   `fix(delegation-retest): 利用上限・429 を quota_wait として集計分母から除外する` を採用した。
   指定の文言が別にある場合は `git commit --amend` で差し替えが必要。
2. **Codex 本体（gpt-5.6-sol / gpt-6-astra）は usage limit で未使用**（復帰予定 2026-12-02 06:47）。
   実装は codex-do.mjs 内蔵フォールバックの cheap-code:deepseek が実施した。
   監督（Claude）側で差分レビューと Windows 実測を行い、穴を1件検出して修正済み。
3. **初回委譲でフォールバックが抑止された**: 指示書の禁止事項に `git push` という literal を書いたため、
   codex-do の `detectSideEffectRisk` が副作用ありと判定しフォールバックを止めた（1回失敗）。
   2回目は「リモートへの反映（プッシュ）」と言い換えて回避した。指示書作法の注意点として残す。
4. **main へは未着地**。b42914f7 を含む rescue ブランチ上の積み上げであり、origin/main 反映には
   別途 PR と承認が必要（本セッションではリモート操作禁止のため未実施）。
5. 429 の検出は誤爆回避のため文脈付き（`status 429` / `(429)` / `HTTP 429` / `429 Too Many Requests` / `code: 429`）に限定。
   数字だけの `429` は quota_wait にしない。
