# X-0141 隔離テストでコード最適化を証明するワークフロー

「AIが速くしたと言った」を証拠に変えるための実動ツール一式。
遅い関数をプロファイルで特定し、別作業コピーで候補変更を作り、オリジナルと同一条件で
実行時間・出力の正確性・メモリ使用を比較する。改善が数字で出たときだけ適用する。
不確実なら `inconclusive` と報告して適用しない。

- 前提: Node 24.14 以上 / Git
- 外部依存: なし（Node標準モジュールのみ）
- 実装: `tools/perf-proof.mjs`, `tools/cpuprofile-top.mjs`
- テスト: `tools/perf-proof.test.mjs`, `tools/cpuprofile-top.test.mjs`

## 5手順とコマンドの対応

| # | 手順 | コマンド |
|---|---|---|
| 1 | プロファイルして遅い関数を特定 | `node --cpu-prof --cpu-prof-dir .perf bench.mjs` → `node tools/cpuprofile-top.mjs .perf/*.cpuprofile` |
| 2 | 別作業コピーを作成 | `git worktree add ../wt-candidate main`（またはディレクトリ複製） |
| 3 | 候補変更をオリジナルと比較テスト | `node tools/perf-proof.mjs --baseline . --candidate ../wt-candidate --module bench.mjs --export work --runs 5` |
| 4 | 実行時間・正確性・メモリを比較 | 同上（出力ハッシュ・RSS・中央値を自動比較） |
| 5 | 適用前にdiffを表示 | `--show-diff`。improved のときだけ適用 |

## 使い方

```bash
# モジュール関数を比較（同一の export・同一引数で実行）
node tools/perf-proof.mjs \
  --baseline ./orig --candidate ./candidate \
  --module bench.mjs --export work --args '[40000]' \
  --runs 5 --warmup 1 --min-improve 0.05 --show-diff --json report.json

# シェルコマンドを比較（stdout の一致と実行時間を見る）
node tools/perf-proof.mjs \
  --baseline ./orig --candidate ./candidate \
  --command "node build.mjs" --runs 3
```

- `--runs` は最低3に丸める。`--warmup` 回は計測前に捨て実行する。
- ベースラインと候補は交互に実行し、片方に有利なドリフトを避ける。
- `--module` は各ディレクトリ内の相対パス。外に出るパスは拒否する。

## 判定

| 条件 | verdict | 終了コード | 適用 |
|---|---|---|---|
| 出力ハッシュ不一致、または run 間で出力が不安定 | `incorrect` | 4 | しない |
| ばらつき (max-min)/median > 0.5 | `inconclusive` (noisy) | 3 | しない |
| メモリが +10% かつ +4MiB 超 | `regressed` (memory) | 2 | しない |
| 実行時間が 5% 以上短縮（`--min-improve`） | `improved` | 0 | diff確認後に適用 |
| 実行時間が 5% 以上増加 | `regressed` (runtime) | 2 | しない |
| どれにも当たらない | `inconclusive` | 3 | しない |

終了コードだけで「適用してよいか」を機械的に判断できる。AIエージェントやCIは
`improved`（0）以外では変更を適用しない。

## 出力例

```
perf-proof: improved (runtime)
  baseline : median 41.203ms  (min 40.887 max 42.110)  hash 3f9c1a0b7d21
  candidate: median 12.744ms  (min 12.501 max 13.002)  hash 3f9c1a0b7d21
  speedup  : 3.23x   runtimeRatio 0.309   memRatio 0.812
  diff     :  impl.mjs | 6 +++---
apply: diff を確認し、candidate の変更だけを適用する
```

実測値（2026-12-15、Node v24.22.2 / Windows 10 Pro、`tools/fixtures/perf-proof/`）:

| ケース | baseline | candidate | speedup | exit | verdict |
|---|---|---|---|---|---|
| 真の改善 | 120.16ms | 13.64ms | 8.81x | 0 | improved |
| 出力不一致 | 115.71ms | 124.35ms | — | 4 | incorrect |
| 回帰（120ms追加） | 1.51ms | 121.97ms | — | 2 | regressed |

詳細な実測レポートは `sample-report/2026-12-15-summary.md`。

## MCPサーバー15ツール対応（v3）

v3 のMCPサーバーは15ツールを公開する想定。本リポジトリでは常駐サーバーを立てず、
同等機能をCLIで提供する。ツール境界の対応:

| # | MCPツール | 本実装での代替 |
|---|---|---|
| 1 | profile_run | `node --cpu-prof` |
| 2 | profile_top | `tools/cpuprofile-top.mjs` |
| 3 | copy_create | `git worktree add` |
| 4 | copy_remove | `git worktree remove` |
| 5 | bench_module | `perf-proof.mjs --module` |
| 6 | bench_command | `perf-proof.mjs --command` |
| 7 | measure_memory | `perf-proof.mjs`（RSS前後差） |
| 8 | hash_output | `perf-proof.mjs`（SHA-256） |
| 9 | compare_runs | `perf-proof.mjs`（中央値比較） |
| 10 | decide_verdict | `decideVerdict()` |
| 11 | diff_show | `perf-proof.mjs --show-diff` |
| 12 | report_write | `perf-proof.mjs --json` |
| 13 | report_read | 保存したJSONを読む |
| 14 | gate_apply | 終了コード 0 以外は適用しない |
| 15 | noise_check | `inconclusive (noisy)` |

常駐MCP化は外部プロセス・認証・権限の判断が必要なため、この提案では行わない。

## オージャストへの適用: ブース画像多用ページ

対象は展示会ブース画像を多く載せるページ（事例ギャラリー等）のカスタムJS/CSS。
本リポジトリには本番サイトのソースが無いため、適用はサイトのリポジトリがある席で行う。

1. カスタムJSを `node --cpu-prof` でプロファイルし、画像デコード後のレイアウト計算・
   スクロール処理・ループ内DOM操作のうち自己時間の大きい関数を特定する。
2. `git worktree add` で候補コピーを作り、候補変更を1つずつ書く
   （例: 画像の遅延読み込み、`srcset` 追加、DOM更新の一括化）。
3. 同一の画像リスト・同一ビューポート条件のワークロードを `perf-proof.mjs` で比較する。
   生成HTML/描画結果のハッシュ一致も確認する。
4. `improved` かつ出力一致かつメモリ非悪化の変更だけを、diff確認のうえ適用する。
5. 基準を満たさなければ `inconclusive` として適用しない。

本番反映は公開に当たるため、この自動セッションでは行わない（本人承認の範囲）。

## 検証の記録

- `node --test tools/perf-proof.test.mjs tools/cpuprofile-top.test.mjs` の結果は
  `sample-report/` に残す。
- 判定ロジックは `decideVerdict()` の純関数としてテストで固定している。
