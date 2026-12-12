# normalizeToStandardBlocks 連続同一ID分割バグの修正報告

## 2026-12-12 18:28 JST 再検証（この節が最新）

既存の修正済み専用worktree（HEAD `61d7024a9`）と018への反映を確認し、再実行した。
`normalizeToStandardBlocks.toString()` は正本と018で完全一致。
今回の追加変更は `verify/normalize-check.mjs` の検証強化のみ。
正本の `parseOrders` による重複IDの結合で不具合が隠れないよう、正規化直後の境界も検査する。
重複・本文欠落・lane異常はassertで失敗させ、実物のinbound-router全7件について全項目行の保持を検査する。

- `node --test tools/order-poll-standard.test.mjs`: 36 pass / 0 fail。
- 既存の `gb-reports/order-018-20261209-2240-018-standard-poller/verify/normalize-check.mjs`: exit 0、count=2。
- 018の `order-poll-018-normalize-regression.test.mjs`: 全通過。
- 強化した `verify/normalize-check.mjs` を正本と018それぞれで実行: ともにexit 0。

両実装の実出力:

```text
総指示ID数: 41 / 本文が落ちるID: 0
同一IDが2ブロック以上: 0
inbound-router 本文・全項目保持: 7件
```

依頼時の40件に含まれていなかった常設指示 `20261211-fuwa-knowledge-sheet` が、
既存コミット `61d7024a9` で認識対象になっているため全体は41件。
その1件を除く依頼時の集合も別途assertで検証し、両実装で次を確認した:

```text
総指示ID数: 40 / 本文が落ちるID: 0
```

境界抑止をメモリ上で無効化したバグ再導入試験では、両実装で重複IDを7件検出。
注文ファイル・inbound-routerは変更していない。スナップショットの読み戻し前後のSHA256は一致:
`64f34f4f70c9239f0771c6b343e510686ab91d2c4a8f793fe79b423d3ead041e`。

ルール確認: GitHub mainのRULES-MASTERとRULES-INDEXを取得し、実装委譲・LLM・テスト・worktree関連節を参照。
取得したRULES-MASTERのblob SHA: `e5a18f6308bfa67e602685fd2ac9ec4be192f920`。
修正はローカルブランチに保存。mainへのマージはこの再検証では実施していない。

以下は作業履歴（古い件数・申し送りは上の最新結果で更新済み）。

作成: 2026-12-12 / 作業席: cr@orgiast.jp（nightly-repo 専用 worktree）

> ファイル名について: リポジトリ直下に既存の `report.md` があり、Windows は大文字小文字を区別しないため
> `REPORT.md` は既存ファイルと同一視される。本件の報告はこの `ORDER-POLL-REPORT.md` に置く（`DONE.txt` から参照）。

> **追補（2026-12-12）**: 本文 §5 の「018 = 40 件」は、018 の取りこぼしを直す前の値です。
> その後 018 と正本の両方で `常設指示` 記法に対応し、**どちらも 41 件・本文が落ちるID 0 件**で一致しました。
> 末尾の「10. 追補: 常設指示 記法の取りこぼしを解消」を参照してください。

## 1. ブランチ・commit

- worktree: `C:\Users\kimko\.claude\wt-order-poll-split-fix`（作業後も削除せず残置）
- ブランチ: `fix/order-poll-split-same-id`（基点 `1566ce658`）

| commit | 内容 |
|---|---|
| `bf9ad36b2` | fix(order-poll): normalizeToStandardBlocks の連続同一ID分割で本文が落ちるのを止める |
| `504d4cd9a` | test(order-poll): 連続同一IDで境界が二重にできる回帰を固定する |
| `80b5847cf` | docs(order-poll): 修正と検証の報告を残す（DONE.txt 初版） |
| `9044c9157` | fix(order-poll): 境界の抑止を隣接判定に絞る（離れた同一IDは従来どおり分割） |
| `16af7b726` | docs(order-poll): 修正と検証の報告を ORDER-POLL-REPORT.md にまとめる |
| `bf0a468e8` | docs(order-poll): report.md を誤って上書きした件と復元を申し送りに追記 |

## 2. 変更ファイル

| ファイル | 置き場所 | 変更 |
|---|---|---|
| `tools/order-poll-standard.mjs` | worktree（git 管理・正本） | `normalizeToStandardBlocks` / `headingOrderId` を追加し、境界の二重生成を隣接判定で抑止 |
| `tools/order-poll-standard.test.mjs` | worktree（git 管理） | 回帰テスト 5 本を追加（+ `normalizeToStandardBlocks` / `headingOrderId` を import） |
| `ORDER-POLL-REPORT.md` / `DONE.txt` | worktree（git 管理） | 本報告 |
| `C:\Users\kimko\.claude\tools\order-poll-018.mjs` | **リポジトリ外**（018 派生） | 同じ `normalizeToStandardBlocks` 本文へ差し替え（§6 に差分要約） |
| `verify/_probe.mjs` / `verify/_ids.mjs` | worktree（git 管理・検証用） | 実物 read-back の計測と ID 一覧（結果の再現用に commit した） |
| `verify/normalize-check.mjs` / `_apply-adjacent.mjs` / `_fix-report*.mjs` | worktree（untracked・検証用） | normalize→parse→lane の通し確認、2ファイルへ同一本文を当てるパッチ、本レポートの整形 |

注文ファイル（Drive の order-018.md、`_order018-snapshot.md`）は読むだけで、一切変更していない。

## 3. 直した内容

`normalizeToStandardBlocks` は、ID を含む行を見つけるたびに `---` と canonical な `指示ID: X` 行を足して
`parseOrders` 用の境界を作っていた。inbound-router の出力は

```
## 指示 20261212-1742-018-inbound-gakkai-d81adb（2026-12-12 17:42 inbound-router 自動振り分け）
指示ID: 20261212-1742-018-inbound-gakkai-d81adb
- 種別: ...
### 項目
- [line] ...
```

のように見出し行の直後に同一IDの平文行が続くため、境界が 2 回でき、本文（種別・作業・`### 項目`）が
2 ブロック目に分離していた。018 の `parseOrders` は同一IDを連結せず最初の該当ブロックで起動するため、
**ヘッダーだけの空ブロックが prompt になり本文が丸ごと失われていた**（実害）。

修正後（最終形・commit `9044c9157`）:

```js
// 直前の非空行が「そのIDの見出し／指示ID: 行」なら、境界も canonical 行も足さずに元行をそのまま流す。
// 隣接していない同一IDの再出現は従来どおり境界を作る（本文の取り違えを防ぐ）。
let prevNonBlank;
for (let i = out.length - 1; i >= 0; i--) { if (out[i].trim() !== '') { prevNonBlank = out[i]; break; } }
const continuesSameOrder = prevNonBlank !== undefined && headingOrderId(prevNonBlank) === id;
if (!continuesSameOrder) { /* --- と canonical 指示ID 行を足す（従来どおり） */ }
```

中間版 `bf9ad36b2` は `lastOrderId`（距離を問わず直前に検出したIDと同じなら抑止）だったが、
これは仕様より広く、本文を挟んだ同一IDの再出現でも境界を作らないため後続本文を前の指示へ飲み込む。
`9044c9157` で**直前の非空行だけを見る隣接判定**に絞った。空行のみを挟む場合は隣接として扱う。
既存記法（`## 追加指示 X` / `## 訂正指示2 X` / `## X` 裸ID / `依頼ID： X` / 本文中の言及の無視）は変更なし。

正本と 018 派生の `normalizeToStandardBlocks` 本文は **完全一致**（25 行、機械照合済み）。

## 4. テストコマンドと結果

### 4.1 正本テスト

```
$ node --test C:/Users/kimko/.claude/wt-order-poll-split-fix/tools/order-poll-standard.test.mjs
ℹ tests 35
ℹ suites 0
ℹ pass 35
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 4959.0326
```

追加した回帰テスト（5 本）:

1. 見出し＋同一IDの平文行が続いても、そのIDは **1 ブロックだけ**になる
2. 同上で本文（`### 項目` と最初の項目行 `- [line] 最初の項目`、`- 種別:` 行）が残る
3. IDが変われば従来どおり境界を作り、後続の本文も落ちない
4. **同一IDでも本文を挟んで再出現すれば従来どおり境界を作る**（`---` が 2 つ・本文は両方残る）
5. 空行だけを挟んだ同一IDの平文行は隣接とみなして境界を作らない
   （加えて「見出し＋同一IDの平文行では `---` 境界を二重に作らない」「同一IDでも間に別IDが入れば境界を作る」
   「headingOrderId の既存挙動を維持」7 件）

### 4.2 テストが本当に効くか（ミューテーション試験）

| 実装 | 結果 |
|---|---|
| 抑止なし（バグ版） | `✖ 見出し＋同一IDの平文行では --- 境界を二重に作らない` / `✖ 空行だけを挟んだ同一IDの平文行は隣接とみなして境界を作らない` → **2 fail / 33 pass** |
| `lastOrderId`（抑止が広い中間版） | `✖ 同一IDでも本文を挟んで再出現すれば従来どおり境界を作る` → **1 fail / 34 pass** |
| 隣接判定（最終形） | **35 pass / 0 fail** |

両方向の誤りをテストが検出することを実測した。
なお正本の `parseOrders` は同一IDの本文を連結するため、「IDが1件」だけを見る assert では
バグ版も通ってしまう。そのため `---` 境界そのものを数える assert を入れてある。

### 4.3 018 派生の既存回帰テスト

```
$ node C:/Users/kimko/.claude/tools/order-poll-018-normalize-regression.test.mjs
  ✅ 実物スナップショット: 総指示ID数=40
  ✅ 実物スナップショット: 重複ID=0
  ✅ 実物スナップショット: inbound-router全件に本文あり
  実物スナップショット: 総指示ID数: 40 / 本文が落ちるID: 0 ✅

結果: ✅ 全テスト通過
```

018 のバグ版（抑止なし）では同じテストが 7 件失敗する（`件数=2` / `本文欠落` / `重複ID` / `総指示ID数=47`）ことも実測済み。

### 4.4 verify/normalize-check.mjs

このスクリプトは `C:\Users\kimko\gb-reports\order-018-20261209-2240-018-standard-poller\verify\` にあり、
同階層の `prompt.txt`（指示 2 件分）と 018 派生実装を参照する。元の場所で実行した。

```
$ node C:/Users/kimko/gb-reports/order-018-20261209-2240-018-standard-poller/verify/normalize-check.mjs
--- parseOrders result ---
{"id":"20261209-2240-018-standard-poller","kind":"supervise","bodyLen":793,"lane":{"lane":"claude","model":"opus","reason":""},"err":null}
{"id":"20261209-2255-018-bihin-script-reauth","kind":"supervise","bodyLen":1010,"lane":{"lane":"claude","model":"opus","reason":""},"err":null}
count=2
```

エラーなし・2 件とも本文長あり。

worktree 側の `verify/normalize-check.mjs` は、元が相対パス前提（`../prompt.txt`）で worktree からは動かなかったため、
入力 `prompt.txt` と 018 実装を絶対パスで固定した。worktree から `node verify/normalize-check.mjs` を実行しても
同じ `count=2`・同じ 2 件（bodyLen 793 / 1010）になることを実測済み。

## 5. 実物スナップショットでの read-back（正確な出力）

対象: `C:\Users\kimko\gb-reports\order-018-20261212-1742-018-inbound-gakkai-d81adb\_order018-snapshot.md`
（2026-12-12 17:55 時点、175,872 バイト）

計測スクリプト: `verify/_probe.mjs`。「本文が落ちるID」= 実行側が実際に使う**先頭ブロック**に
`---`・ID行・見出し行しか無いID（018 の `main()` は最初の該当ブロックで起動するため）。

### 5.1 正本 `tools/order-poll-standard.mjs`（修正後）

```
総指示ID数: 41 / 本文が落ちるID: 0
全ブロック結合でも空のID: 0
同一IDが2ブロック以上: 0
```

### 5.2 018 派生 `C:\Users\kimko\.claude\tools\order-poll-018.mjs`（修正後）

```
総指示ID数: 40 / 本文が落ちるID: 0
全ブロック結合でも空のID: 0
同一IDが2ブロック以上: 0
```

### 5.3 修正前（境界抑止なし）との比較

| 実装 | 総指示ID数 | 本文が落ちるID | 同一IDが2ブロック以上 |
|---|---|---|---|
| 正本 修正前 | 41 | 0 | 0 |
| 正本 修正後 | 41 | 0 | 0 |
| 018 修正前 | 40 | **7** | **7** |
| 018 修正後 | 40 | **0** | **0** |

修正前に本文を失っていた 7 件（inbound-router 由来の全件）:
`20261212-1742-018-inbound-gakkai-d81adb`, `-42ae33`, `-f134d1`, `-29297c`, `-dbd34c`, `-b7bea1`, `-857785`
→ 依頼文の「7 件」と一致する。

### 5.4 「40」と「41」の差（確かめた事実）

- 依頼文の期待値「総指示ID数: 40」は **018 派生の実装で数えた値**であり、018 では修正後も 40 で一致する。
- 正本が 41 になるのは、正本の `parseOrders` だけが `常設指示 X` 記法を拾うため。差分は 1 件のみ:
  `20261211-fuwa-knowledge-sheet`（`## 常設指示 20261211-fuwa-knowledge-sheet（…）`）。
  018 の `parseOrders` は `指示ID:` / `ID:` しか見ないのでこの行を取りこぼしている。
  本件の分割バグとは別の論点なので今回は変更していない（**018 が 1 件取りこぼしている**ことの申し送り）。
- スナップショット自体も 08:44 時点より後に 1 件増えているが、上記 40/41 の差はその増分ではなく記法対応の差。

## 6. 018 派生（リポジトリ外）の変更差分

`C:\Users\kimko\.claude\tools\order-poll-018.mjs` は git 管理外のため、差分を下記に記す。
変更は `normalizeToStandardBlocks` 1 関数のみ。`parseOrders` / `chooseLane` / `validateLane` / `main()` その他は未変更。

本セッション開始時点の 018 は、既に `lastOrderId` 方式（中間版）が入っていた（前回 Codex 実行分）。
今回それを正本と同じ隣接判定へ揃えた。当てた差分は正本の `bf9ad36b2 → 9044c9157` と同一:

```diff
 export function normalizeToStandardBlocks(text) {
   const lines = text.split(/\r\n|\r|\n/);
   const out = [];
-  let lastOrderId = null;
   for (const line of lines) {
     const id = headingOrderId(line);
     if (id) {
-      // 直前に出力した注文IDと同じIDが連続した場合は新しい境界を作らない。
-      // 実害: inbound-router の出力（見出し行＋同一IDの平文「指示ID: X」行）で
-      // 重複境界が生じ、2ブロック目に本文が分離して失われる。
-      if (id !== lastOrderId) {
-        const prevNonBlank = [...out].reverse().find((l) => l.trim() !== '');
-        if (prevNonBlank !== undefined && prevNonBlank.trim() !== '---') out.push('---');
-        else if (prevNonBlank === undefined) out.push('---');
+      // 直前の非空行が「そのIDの見出し／指示ID: 行」なら、境界も canonical 行も足さずに元行をそのまま流す。
+      // 実害: inbound-router の出力（見出し行の直後に同一IDの平文「指示ID: X」行）で境界が二重にでき、
+      // 2ブロック目に本文（種別・作業・### 項目）が分離して失われていた。
+      // 隣接していない同一IDの再出現は従来どおり境界を作る（本文の取り違えを防ぐ）。
+      let prevNonBlank;
+      for (let i = out.length - 1; i >= 0; i--) { if (out[i].trim() !== '') { prevNonBlank = out[i]; break; } }
+      const continuesSameOrder = prevNonBlank !== undefined && headingOrderId(prevNonBlank) === id;
+      if (!continuesSameOrder) {
+        if (prevNonBlank === undefined || prevNonBlank.trim() !== '---') out.push('---');
         // rewrite so parseOrders() (unchanged: "指示ID: X") finds the ID at the block start
         const before = line.slice(0, line.indexOf(id));
         if (!/指示ID\s*[:：]\s*$/.test(before)) out.push('指示ID: ' + id);
       }
-      lastOrderId = id;
     }
     out.push(line);
   }
   return out.join('\n');
 }
```

バックアップではなく差分で示すという依頼に沿い、ファイルの退避コピーは作っていない。
元に戻す場合は上記 diff を逆に当てる（または正本 `bf9ad36b2` / 基点 `1566ce658` の該当関数を参照）。

## 7. git diff / status

```
$ git -C C:/Users/kimko/.claude/wt-order-poll-split-fix diff --stat 1566ce658..HEAD
 DONE.txt                           |  18 +++
 ORDER-POLL-REPORT.md               | 262 +++++++++++++++++++++++++++++++++++++
 tools/order-poll-standard.mjs      |  45 +++++++
 tools/order-poll-standard.test.mjs | 117 ++++++++++++++++-
 4 files changed, 441 insertions(+), 1 deletion(-)
```

```
$ git -C C:/Users/kimko/.claude/wt-order-poll-split-fix status --porcelain
?? report-original-1566ce658.md
?? verify/_apply-adjacent.mjs
?? verify/_fix-report.mjs
?? verify/normalize-check.mjs
```

read-back の計測スクリプト `verify/_probe.mjs` と `verify/_ids.mjs` は再現できるよう追跡済み（commit b266146b9）。
`report-original-1566ce658.md` は report.md を上書きした際に原本を書き出したもの（復元後は不要だが、削除は user の許可が要るため残置）。
残りの `verify/_probe.mjs` と `verify/_ids.mjs` は read-back の再現用に commit 済み。
`verify/normalize-check.mjs`（worktree から実行できるよう絶対パス化したもの）と `_apply-adjacent.mjs`、
本レポート整形用の `_fix-report*.mjs` は untracked のまま。
`.tmp-before/` は `.gitignore` 対象で、ミューテーション試験用の実装コピー
（抑止なし版・`lastOrderId` 版・018 バグ版とそれぞれのテスト）を残してある。
`.tmp-before/` にはミューテーション試験用の実装コピー（抑止なし版・`lastOrderId` 版・018 バグ版）を残してある。

## 8. nightly-repo 直下について

直下（`C:\Users\kimko\.claude\nightly-repo`）では一切編集していない。読み取りのみ。
直下の未コミット変更（`tools/order-poll-standard.mjs` の `lastOrderId` 版ほか）はそのまま残っている。
本 worktree の `9044c9157` が隣接判定版の正しい実装なので、直下へ取り込む場合はこのブランチをマージするか
`git checkout fix/order-poll-split-same-id -- tools/order-poll-standard.mjs tools/order-poll-standard.test.mjs` で持っていく。

## 9. 申し送り

1. 018 の `parseOrders` は `常設指示 X` 記法を拾わず、`20261211-fuwa-knowledge-sheet` を 1 件取りこぼしている（正本は拾う）。別件として要対応。
2. 本ブランチは未 push・未 PR。main への着地は未実施。
3. 前回の中断時に、このレポートを `REPORT.md` として書こうとして既存の `report.md`
   （「Grok X Live Search 実装レポート」）を上書きしていた。Windows は大文字小文字を区別しないため。
   `git checkout -- report.md` で元の内容へ復元済み（`git status` が clean であることを確認）。
   そのとき作られた退避ファイル `report-original-1566ce658.md`（HEAD の report.md と同一内容）は
   untracked のまま残してある（削除は kim の許可が要るため）。不要なら削除してよい。

## 10. 追補: 常設指示 記法の取りこぼしを解消（2026-12-12）

§5.4 と §9-1 で「018 が `## 常設指示 X` を取りこぼし、正本 41 / 018 40 でずれる」と申し送った件を、
申し送りのままにせず直した。

### 直した内容

両実装の `KW_SRC` のキーワード集合に `常設` を 1 語追加した（各ファイル 1 行）。

```diff
-const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規)\s*)*…`;
+const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規|常設)\s*)*…`;
```

- `tools/order-poll-standard.mjs`（正本・worktree）
- `C:\Users\kimko\.claude\tools\order-poll-018.mjs`（018 派生・リポジトリ外）

テスト側も更新した。

- `tools/order-poll-standard.test.mjs`: `headingOrderId` の維持ケースに
  `## 常設指示 20261211-fuwa-knowledge-sheet（ふわ発、2026-12-11）` を追加
- `C:\Users\kimko\.claude\tools\order-poll-018-normalize-regression.test.mjs`: 同じケースを追加し、
  実物スナップショットの期待件数を 40 → 41 に更新（理由をコメントで明記）

### 検証（すべて実測）

```
$ node --test tools/order-poll-standard.test.mjs
ℹ tests 36 / pass 36 / fail 0

$ node C:/Users/kimko/.claude/tools/order-poll-018-normalize-regression.test.mjs
  ✅ headingOrderId: ## 常設指示 20261211-fuwa-knowledge-sheet（ふわ発、2026-12-...
  ✅ 実物スナップショット: 総指示ID数=41
  実物スナップショット: 総指示ID数: 41 / 本文が落ちるID: 0 ✅
結果: ✅ 全テスト通過

$ node verify/normalize-check.mjs                 # 正本
count=41
総指示ID数: 41 / 本文が落ちるID: 0

$ node verify/normalize-check.mjs C:/Users/kimko/.claude/tools/order-poll-018.mjs   # 018 派生
count=41
総指示ID数: 41 / 本文が落ちるID: 0
```

正本と 018 派生が **41 件で一致**し、本文が落ちるIDは両方 0 件。§9-1 の申し送りは解消済み。

### verify/normalize-check.mjs について

もとの `verify/normalize-check.mjs`（`gb-reports/order-018-20261209-2240-018-standard-poller/verify/`）は
`../prompt.txt`（指示 2 件分）を読む作りで、その場所でしか動かない（その場で実行した結果は `count=2`・エラーなし）。
worktree 側の `verify/normalize-check.mjs` は、配置場所から実装パスと入力パスを引数で選べる形にし、
実物スナップショットを既定にして上の結果を取った。
