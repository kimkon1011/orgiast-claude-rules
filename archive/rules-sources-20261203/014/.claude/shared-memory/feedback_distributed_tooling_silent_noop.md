---
name: feedback_distributed_tooling_silent_noop
description: 配布ツールは「例外ゼロ・出力ゼロ」で静かに死ぬ。起動判定・取得失敗の巻き添え・async内process.exitの3つを必ず塞ぐ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 1d4b15d5-5f8f-4150-a4e8-ecf4e1c12f7b
  modified: 2026-08-28T14:09:44.459Z
---

配布物（全PCへ配る hook/CLI/同期スクリプト）は**エラーも出さず何もしない**形で壊れる。2026-08-19 に3つ同時に実機で踏んだ。新しく配布ツールを書く/触る時は必ずこの3点を確認する。

1. **起動判定を文字列比較でやらない**。`import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href` 型の判定は、配布パスが symlink/junction だと外れて `main()`/`cli()` が一度も呼ばれず**出力ゼロ・exit 0**。kim機は `~/orgiast-claude-rules` が `Downloads\orgiast-claude-rules` へのジャンクションで、ONBOARDING と skill が案内している `~/` 経路のコマンド全部が無言だった。→ `tools/is-entry.mjs`（realpath解決＋Windowsは大小無視）に統一済み。
2. **取得の失敗を配布本体の巻き添えにしない**。`git pull → skill配布 → hook登録` を1つの try に入れると、pull が1回失敗した端末は以後ずっと配布も登録もされない（ログ1行だけ）。pull は未追跡ファイル衝突・認証切れ・ネット断で普通に失敗する。→ 取得だけ独立 try/catch、失敗は console にも出す。
3. **async 関数の中で `process.exit()` を呼ばない**。top-level await の評価中に強制終了すると Windows の Node が `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` でクラッシュ（exit -1073740791）。早期終了は `return`。**hook では被害がもう一段深い**: stdout に `additionalContext` を書けていても exit!=0 だと Claude Code が hook 失敗として扱い注入を丸ごと捨てる。しかも落ちるのは終了時に async handle が残っている経路だけ(fetch を伴う cold cache 初回など)なので、普段は動いて見える。makimono-gate が実際にこれで、24時間ごとの最初の依頼だけ候補注入が消えていた(2026-08-19 実測 3/3 再現・PR #22 で修正)。ネットワークI/Oをしない hook(cost-routing-gate/model-agent-guard 等7本)は同じ書き方でも落ちないことを実測確認済み。**再発は selftest でソース文字列を機械的に禁止して縛る**(`process.exit(` を含んだら FAIL)。
4. **設定ファイルの BOM を読めない実装にしない**。`~/.claude/settings.json` に UTF-8 BOM が付いていると `JSON.parse` が `Unexpected token '\ufeff'` で失敗し、register-hooks は `hook registration failed` をログに1行残すだけで終わる＝**そのPCでは配布hookが一度も登録されない**（2026-08-19 百瀬機で発覚。PowerShell の `Set-Content -Encoding UTF8` が BOM を付けるので Windows では普通に起きる）。→ 読む側を BOM 耐性にするだけでなく、**検出したら BOM 無しで書き戻して治す**（他ツールも同じ理由で失敗し続けるため）。各PCに「BOMを手で外してください」と依頼するのは配布物の設計ミス。

**Why**: 配布ツールは「動かなくても誰も気づかない」のが最大のリスク。CI も人の目も通らず、次に誰かが手作業で気づくまで全社の更新が止まる。

**How to apply**: 実装後に必ず ①symlink/junction を作ってその経路で実行 ②取得を意図的に壊した偽 HOME(`ORGIAST_HOME`) で完走するか ③全終了経路で exit 0 か、を実測する。「たぶん動く」で完了報告しない。配布の穴は**実機で1回動かすまで見えない**（skill が `~/.claude/skills` へ一度も配られていなかった穴も同じ日に発覚）。

**続報(2026-08-20)**: 3 は「元は同期スクリプトだったファイルに後から top-level await を足した」だけで再演する。`tools/tool-adoption-check.mjs` に版ドリフト照合(fetch)を入れた瞬間、末尾の `process.exit(0)` が `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`(exit 3221226505) を起こし、レポートは全部 stdout に出ているのに 呼び出し側が失敗扱いにした。**await を1つ足したら、そのファイル内の全 `process.exit()` を `process.exitCode` へ**。回帰は「--dry-run が exit 0」を assert するガードで縛れる(変異テストで FAIL することを確認済み)。 [[feedback_verify_distribution_by_blob_sha]]

**続報(2026-08-28) — 1 の統一が終わっていない**: `tools/is-entry.mjs` へ寄せたはずが、素の
`path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)` が残っているファイルがある。
junction 経由でリポを置いた一時HOMEで `line-digest.mjs` を叩いたら **出力ゼロ・exit 0** を再現した
（Node は import.meta.url を実体パスへ解決するが argv[1] は junction のまま → isMain が false）。
新規ファイルを足すときに素の比較をコピペすると簡単に戻る。**触ったファイルは is-entry を使っているか毎回見る。**

**5. 配る設定値は「読む側の配線」を先に確認する（2026-08-28 追加）**: `~/.claude/.env.local` に
値を置いても、読む側が env ファイルをロードしていなければ **配布は成功ログを出したまま何も起きない**。
`batch-producer.mjs` は `process.env` を直接見るだけで env ファイルを読まず、`nightly-batch.ps1` も
node 起動前に env を読まない。つまり `ORGIAST_BATCH_SESSION_SUMMARY` は夜間実行では常に undefined。
env ファイルを読むのは `batch-run.mjs` だけ（provider キー用に `readEnvValue`）で、作法が揃っていない。
**設定を配る前に、その値を読むコードを grep して実際にロード経路があるか確かめる。** 無いまま配ると
「効かない設定を配って配布成功と報告する」= この文書が潰そうとしている型そのものを新規に作ることになる。

[[feedback_distributed_hooks_never_registered_on_windows]] [[feedback_test_under_real_runtime_conditions]] [[feedback_gha_token_missing_actions_read]] [[project_makimono_agent_integration]] [[feedback_self_heal_chain_must_not_be_circular]] [[feedback_exit_zero_hides_nightly_batch_failure]]

## 索引の要約
- isMain判定/取得失敗の巻き添え/async内exit/BOM/**配る設定は読む側の配線を先に確認**
