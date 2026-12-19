# X-0141 実装仕様（Codex委譲用）

目的: 「AIコード最適化を隔離テストで証明する」ワークフローのうち、証拠を出す部分（手順2〜5）を
実動する Node ツールとして実装する。Node 24.14+ / Git 前提。外部依存なし（Node標準のみ）。

リポジトリ: C:\Users\kimko\.claude\auto-session-repo（この中だけで作業）
作成するファイル（新規のみ。既存ファイルは触らない）:

1. tools/perf-proof.mjs        … 隔離比較ハーネス本体
2. tools/perf-proof.test.mjs   … node:test によるテスト
3. tools/cpuprofile-top.mjs    … .cpuprofile から自己時間上位関数を出す（手順1の補助）
4. tools/cpuprofile-top.test.mjs
5. tools/fixtures/perf-proof/baseline/impl.mjs
6. tools/fixtures/perf-proof/candidate-fast/impl.mjs
7. tools/fixtures/perf-proof/candidate-slow/impl.mjs
8. tools/fixtures/perf-proof/candidate-wrong/impl.mjs

## tools/perf-proof.mjs

ESM。`#!/usr/bin/env node` と JSDoc コメント（使い方）を先頭に付ける。
`export function median(values)` と `export function decideVerdict(input)` を export（テストから直接importする）。
末尾は `if (isEntry(import.meta.url)) main();` 方式（他ツールに倣う。is-entry.mjs が無ければ
`fileURLToPath(import.meta.url) === path.resolve(process.argv[1])` で判定）。

### CLI
```
node tools/perf-proof.mjs --baseline <dir> --candidate <dir> \
  (--module <relpath> --export <fn> [--args '<json>']  |  --command '<cmd>') \
  [--runs 5] [--warmup 1] [--min-improve 0.05] [--max-mem-regress 0.10] \
  [--show-diff] [--json <outfile>]
```
- `--baseline` / `--candidate`: 隔離された2つの作業コピーのディレクトリ（必須）。
- module モード: 各ディレクトリ内の `<module>` を子プロセスで import し、`<export>` 関数を `--args`（JSON配列）で呼ぶ。
- command モード: 各ディレクトリを cwd にしてシェルで `--command` を実行する。
  Windows は `cmd.exe /d /s /c`、それ以外は `/bin/sh -c` で spawn。
- `--runs`（既定5、最低3に丸める）: 計測回数。`--warmup`（既定1）: 計測前に捨て実行。
- 出力: 人間向けサマリ（stdout）と、`--json` 指定時はレポートJSONをファイルにも書く。
- diff: 常に `git diff --no-index --stat` 相当を取得してレポートに含める。`--show-diff` 時は本文もstdoutに出す。
  `git diff --no-index` は差分ありで exit 1 を返すので、exit 1 はエラー扱いにしない。

### 子プロセス計測ランナー（perf-proof.mjs 内に文字列で埋め込まず、別ファイルにしない）
module モードの子は、perf-proof.mjs 自身を `--internal-run` 付きで起動して計測する（自己再帰）。
`--internal-run --module <abs> --export <name> --args <json>` のとき:
- `await import(pathToFileURL(absModule))` → `mod[exportName]` を取得。無ければ `{ok:false,error}` を出して exit 0。
- `global.gc()` があれば呼ぶ。
- `const before = process.memoryUsage(); const t0 = performance.now();`
- `const result = await fn(...args);` `const wallMs = performance.now() - t0; const after = process.memoryUsage();`
- 結果を `JSON.stringify(result)` し、`crypto.createHash('sha256')` でハッシュ化。
- 最後の1行に必ず `PERF_RESULT <json>` を stdout へ出す:
  `{ok:true, wallMs, rssBefore, rssAfter, heapUsedBefore, heapUsedAfter, resultHash, resultBytes}`。
  例外時は `{ok:false, error}`。
- 親は stdout から `^PERF_RESULT (.+)$` を拾って JSON.parse。無ければエラー。

command モードの計測: 子プロセスを spawn し、`performance.now()` で wall 計測。
stdout 全体の sha256 を `resultHash`、バイト数を `resultBytes` とする。メモリは `null`。
stderr はレポートに先頭2000文字だけ含める。

### 集計・判定（export decideVerdict）
入力:
```
{
  baseline: { times: number[], mem: (number|null)[], hash: string, hashStable: boolean },
  candidate:{ times: number[], mem: (number|null)[], hash: string, hashStable: boolean },
  minImprove: number, maxMemRegress: number
}
```
- times は warmup 除外後の配列。mem は module モードでは `rssAfter`（無ければ null）。
- `median()` を使う。baseline の中央値を b、candidate を c とする。
- 正しさ: `candidate.hash === baseline.hash` かつ両方 hashStable（全run同一）なら correct。
  違えば verdict=`incorrect`、reason=`output-mismatch`。
- ノイズ判定: baseline の `(max-min)/median > 0.5` または candidate 同様 → verdict=`inconclusive`, reason=`noisy`。
- runtimeRatio = c / b。
- memory: 両方 mem があり、baseline 中央値 bm>0 のとき memRatio = cm/bm。`memRatio > 1+maxMemRegress`
  かつ差分が 4MiB 超なら memoryRegressed=true。
- 判定順:
  1. incorrect → `incorrect`
  2. noisy → `inconclusive`
  3. memoryRegressed → `regressed`（reason=`memory`）
  4. runtimeRatio <= 1-minImprove → `improved`
  5. runtimeRatio >= 1+minImprove → `regressed`（reason=`runtime`）
  6. それ以外 → `inconclusive`
- 返り値: `{verdict, reason, baselineMedianMs, candidateMedianMs, runtimeRatio, memRatio, speedup}`。
  speedup = b/c。

### レポートJSON
```
{
  schemaVersion: 1,
  mode: 'module'|'command',
  runs, warmup,
  baseline: {dir, medianMs, minMs, maxMs, memMedian, hash},
  candidate:{dir, medianMs, minMs, maxMs, memMedian, hash},
  verdict, reason, runtimeRatio, memRatio, speedup,
  correct: boolean,
  diff: { hasChanges: boolean, stat: string, patch: string },
  createdAt: ISO文字列
}
```

### 終了コード
- improved → 0
- regressed → 2
- inconclusive → 3
- incorrect → 4
- 引数不足・spawn失敗など → 1

### サマリ出力（stdout）
```
perf-proof: <verdict> (<reason>)
  baseline : median <b>ms  (min <..> max <..>)  hash <先頭12桁>
  candidate: median <c>ms  (min <..> max <..>)  hash <先頭12桁>
  speedup  : <x.xx>x   runtimeRatio <r>   memRatio <m|n/a>
  diff     : <changed files の --stat 1行目 or "no changes">
```
improved のときだけ最後に `apply: diff を確認し、candidate の変更だけを適用する` を出す。
regressed/incorrect/inconclusive のときは `apply: しない（証拠不足）`。

## tools/cpuprofile-top.mjs（手順1補助）
```
node tools/cpuprofile-top.mjs <file.cpuprofile> [--top 10] [--json]
```
- JSON を読み、`nodes[].id → callFrame{functionName,url,lineNumber}` の表を作る。
- `samples[i]` と `timeDeltas[i]`（µs）を使い、各サンプルの自己時間をノードに加算。
  timeDeltas が samples より1長い場合があるので `timeDeltas[i]` を採用（範囲外は0）。
- 自己時間降順で上位 `--top`（既定10）を表形式で出す: `ms`, `%`, `functionName`, `url:line`。
- `--json` は `[{functionName,url,lineNumber,selfMs,percent}]` を出す。
- 引数なし・ファイル不正は exit 1 と分かるメッセージ。

## テスト（node:test + node:assert/strict）
`tools/perf-proof.test.mjs`:
- import { median, decideVerdict } の単体:
  - median([3,1,2]) === 2
  - improved: baseline times [100,102,101], candidate [50,49,51], same hash, stable → verdict improved
  - regressed: 逆 → regressed
  - incorrect: hash 違い → incorrect
  - inconclusive: 同じ times → inconclusive
- 統合（spawnSync で実ツールを起動、cwd はリポジトリルート）:
  - fixture baseline vs candidate-fast を `--runs 3 --warmup 1` → status 0、stdout に `improved`
  - baseline vs candidate-wrong → status 4、`incorrect`
  - baseline vs candidate-slow → status 2、`regressed`
  - command モード: baseline と candidate-fast で `--command "node -e \"console.log(1+1)\""` → 出力同一なので
    status 0 か 3（improved にはならない）。少なくとも status !== 1。
- 統合テストは Windows の spawn 差異を吸収するため `spawnSync(process.execPath, [tool, ...], {encoding:'utf8'})` を使う。

`tools/cpuprofile-top.test.mjs`:
- 合成 cpuprofile を一時ディレクトリに書き、`--top 2 --json` で slow 関数が1位、selfMs>0 を確認。

## fixtures
`baseline/impl.mjs` と `candidate-fast/impl.mjs` は同じ結果を返すが、fast は高速化版。
`baseline/impl.mjs`:
```js
export function work(n = 40000) {
  let s = '';
  for (let i = 0; i < n; i++) s += String.fromCharCode(97 + (i % 26));
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum = (sum + s.charCodeAt(i)) % 1000003;
  return { length: s.length, sum };
}
```
`candidate-fast/impl.mjs`（結果は同一）:
```js
export function work(n = 40000) {
  const parts = new Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const c = 97 + (i % 26);
    parts[i] = String.fromCharCode(c);
    sum = (sum + c) % 1000003;
  }
  return { length: parts.join('').length, sum };
}
```
`candidate-slow/impl.mjs`: baseline と同じ実装に `const end = Date.now() + 60; while (Date.now() < end) {}` を追加して遅くする（結果は同じ）。
`candidate-wrong/impl.mjs`: baseline と同じだが返り値を `{ length: s.length, sum: sum + 1 }` にする。

## DONE_CRITERIA
- `node --test tools/perf-proof.test.mjs tools/cpuprofile-top.test.mjs` が全件 pass。
- `node tools/perf-proof.mjs --baseline tools/fixtures/perf-proof/baseline --candidate tools/fixtures/perf-proof/candidate-fast --module impl.mjs --export work --runs 5 --warmup 1` が exit 0 で `improved`。
- 上記を candidate-wrong に変えると exit 4 で `incorrect`。
- 既存の tools/*.mjs を変更しない。git add / commit / push はしない（監督が行う）。
