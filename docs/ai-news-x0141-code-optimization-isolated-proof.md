# AIニュース提案 [X-0141]: AIコード最適化を隔離テストで証明するワークフロー

**AIに「速くした」と言わせない。遅い関数をプロファイルで特定し、別作業コピーで候補変更を作り、
オリジナルと同じ入力で実行時間・出力の正確性・メモリ使用を比較し、改善が数字で出たときだけ適用する。
不確実なら inconclusive と報告して適用しない。オージャストではブース画像を多用するページの
ロード最適化に適用し、証明された改善だけを反映する。**

観測日: 2026-12-15
出典: AIニュース提案 X-0141（隔離テストで最適化を証明するワークフロー、v3でMCPサーバー15ツール対応）
前提: Node 24.14 以上 / Git

関連: docs/ai-news-x0143-code-vulnerability-differential-scan.md,
docs/ai-news-x0061-self-verify-coding-workflow.md,
docs/ai-news-x0081-agent-unit-test-implementation.md,
docs/ai-news-x0136-prompt-cache-invariant-first.md

## 1. 問題: 「速くなった」の証拠がない最適化

AIにコードを直させると、変更自体は動いても「本当に速くなったか」「出力は変わっていないか」
「メモリを食っていないか」が示されないまま適用されがちである。体感や1回の実行時間はノイズが大きく、
同じ結果を返さない変更（バグ）を速度改善と誤認する事故にもつながる。

この提案の核は「適用の前に、隔離環境で数字と出力を突き合わせる」こと。証拠が出なければ適用しない。
判定は3値（improved / regressed・incorrect / inconclusive）とし、迷う場合は適用しない側に倒す。

## 2. ワークフロー（5手順）

1. **プロファイルして遅い関数を特定する。** `node --cpu-prof` でワークロードを実行し、
   `.cpuprofile` の自己時間上位関数を出す（`tools/cpuprofile-top.mjs`）。推測で関数を選ばない。
2. **別作業コピーを作る。** `git worktree add` かディレクトリ複製で、オリジナルを汚さずに
   候補変更を書く場所を用意する。共有ツリーで直接書き換えない。
3. **候補変更をオリジナルと比較テストする。** 同一モジュール・同一エクスポート・同一引数で、
   ベースラインと候補を交互に実行する（`tools/perf-proof.mjs`）。ウォームアップを捨て、複数回の中央値で見る。
4. **実行時間・出力正確性・メモリ使用を比較する。** 出力はJSON化してSHA-256で一致を確認。
   メモリはプロセスのRSSを使用前後で測る。実行時間は中央値の比（speedup）で判定する。
5. **適用前にdiffを表示する。** 変更点を `git diff --no-index` で出し、improved のときだけ
   「candidate の変更だけを適用する」。regressed / incorrect / inconclusive は適用しない。

## 3. 実装: `tools/perf-proof.mjs`

外部依存なし（Node標準のみ）。2つの隔離ディレクトリを渡し、モジュール関数またはシェルコマンドを
同一条件で実行して比較する。

```bash
# 1) プロファイル（手順1）
node --cpu-prof --cpu-prof-dir .perf bench.mjs
node tools/cpuprofile-top.mjs .perf/*.cpuprofile --top 10

# 2) 隔離コピー（手順2）
git worktree add ../wt-candidate main

# 3〜5) 比較（手順3〜5）
node tools/perf-proof.mjs \
  --baseline . --candidate ../wt-candidate \
  --module bench.mjs --export work --args '[40000]' \
  --runs 5 --warmup 1 --show-diff
```

判定ルール:

| 条件 | verdict | 適用 |
|---|---|---|
| 出力ハッシュ不一致 / run間で不安定 | incorrect | しない |
| ベースラインのばらつき (max-min)/median > 0.5 | inconclusive (noisy) | しない |
| メモリが +10% かつ +4MiB 超 | regressed (memory) | しない |
| 実行時間が 5% 以上短縮（既定 --min-improve 0.05） | improved | diff確認後に適用 |
| 実行時間が 5% 以上増加 | regressed (runtime) | しない |
| どれにも当たらない | inconclusive | しない |

終了コード: improved=0 / regressed=2 / inconclusive=3 / incorrect=4 / 引数・実行エラー=1。
CIやAIエージェントはこの終了コードだけを見て「適用してよいか」を判断できる。

レポートJSONには baseline/candidate の中央値・最小・最大・RSS中央値・出力ハッシュ・diff を含め、
`--json` で保存する。判定は `decideVerdict()` として純関数で export し、テストで固定している。

## 4. MCPサーバー15ツール対応（v3）

v3 ではMCPサーバー経由で15ツールを公開する想定。本リポジトリでは外部常駐サーバーを立てず、
同じ処理をCLI（`perf-proof.mjs`）として実装した。MCP化する場合のツール境界は次の15に分かれる。

| # | ツール | 役割 |
|---|---|---|
| 1 | profile_run | `--cpu-prof` でワークロードを実行 |
| 2 | profile_top | `.cpuprofile` から上位関数を返す |
| 3 | copy_create | worktree/ディレクトリ複製で隔離コピーを作る |
| 4 | copy_remove | 作業コピーを片付ける |
| 5 | bench_module | モジュール関数をN回実行し計測 |
| 6 | bench_command | シェルコマンドをN回実行し計測 |
| 7 | measure_memory | RSS/ヒープの使用量を返す |
| 8 | hash_output | 出力のSHA-256とバイト数を返す |
| 9 | compare_runs | ベースラインと候補の中央値を比較 |
| 10 | decide_verdict | 3値判定を返す |
| 11 | diff_show | 2つのツリーのdiffを返す |
| 12 | report_write | レポートJSONを保存 |
| 13 | report_read | 過去レポートを読む |
| 14 | gate_apply | improved 以外を適用不可にする関門 |
| 15 | noise_check | ばらつきから再計測要否を返す |

本実装は 1・2・5・6・7・8・9・10・11・12 をCLI内に持ち、3・4・13・14・15 は
Git操作と終了コードで代替する。MCP常駐化は別途の判断（外部プロセス常駐・認証）が必要なため、
この提案では行わない。

## 5. オージャストへの適用: ブース画像多用ページのロード最適化

対象: 株式会社オージャストのサイトのうち、展示会ブース画像を多く載せるページ
（事例ギャラリー・ブース制作実績など）。カスタムコード（JS/CSS）がある場合に限る。

適用手順:
1. 対象ページのビルド成果物またはカスタムJSをプロファイルし、画像のデコード・レイアウト・
   スクロール処理など遅い関数を特定する。
2. `git worktree add` で候補コピーを作り、画像の遅延読み込み・`srcset` 追加・
   ループ内DOM操作の一括化などの候補変更を1つずつ書く。
3. `perf-proof.mjs` で、同一の画像リスト・同一ビューポート条件のワークロードを
   ベースラインと候補で比較する。出力（描画結果・生成HTML）の一致も確認する。
4. 5%以上の短縮と出力一致とメモリ非悪化が揃った変更だけを、diff確認のうえ適用する。
5. 1つも基準を満たさなければ「inconclusive」として適用せず、計測条件を見直す。

注意: 本リポジトリにはオージャスト本番サイトのソースは含まれていない。適用はサイトの
リポジトリ/ビルド環境が手元にある席で行う。この提案ではツールと手順、判定基準までを用意し、
本番反映は行わない（送信・公開に当たるため本人承認の範囲）。

## 6. 未確認・制約

- オージャスト本番サイトのカスタムコードの有無と構成は未確認。適用可否はサイト側の実物で判断する。
- メモリ計測はプロセスのRSS前後差で、ピーク値ではない。小さなワークロードではノイズが大きいため
  +4MiB の下限を設けている。
- ブラウザ描画の体感速度はこのツールの対象外。ページロード全体は Lighthouse / PageSpeed を併用する
  （skills/web-perf）。
- MCPサーバーの常駐化・15ツールの公開は未実装（CLIで同等機能を提供）。
