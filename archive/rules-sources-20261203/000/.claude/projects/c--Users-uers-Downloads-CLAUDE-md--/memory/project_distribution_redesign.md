---
name: project_distribution_redesign
description: 全PC配布システムの根本再設計(収束型セットアップ)。Phase 1-3 完了(bootstrap+SessionStart setup.mjs --converge 参照)、Phase 4 未着手。設計書URLと失敗原因5つ
metadata: 
  node_type: memory
  type: project
  originSessionId: 4846dd40-6da4-4670-87af-17a6e7580a7a
  modified: 2026-09-09T18:12:58.543Z
---

kim の要求（2026-09-06・絶対優先）: 「一度実行したら全部設定される／配布プログラムの配り直しは絶対に
行わない／ユーザーの手間をかけさせないことを最優先」。1週間で配布インストーラが7回壊れたため、
継ぎ足しをやめて構造から作り直す。**Fable 5.1 で再設計**と kim 指定（§1.16 例外・このタスク限り）。

設計書（正本）: https://docs.google.com/a/orgiast.jp/document/d/18LUANHKEWJ-0nrS56X7TuSuIJRrPwrj9-s8B4MBE7qw/edit

## 失敗が続いた構造的原因（5つ・個別修正では消えない）
1. 二言語の二重実装（.ps1 フックは鍵を配らず .mjs だけが配る→乖離）
2. コピー配布で凍結（hooks/ に置いたコピーが古いまま）
3. 存在チェック型の検証（本体無しで「OK 29」）
4. クリーンマシン未検証（開発PC=PS7・全部入りでしか試さず、配布先=PS5.1・空で初めて壊れる）
5. 44,000字の PowerShell（PS5.1 の BOM/引用/& 地雷が面積に比例）

## 新設計の核: 「手順の実行」→「あるべき状態への収束」
- `setup-manifest.json` が PC のあるべき状態を宣言（唯一の正）
- `node tools/setup.mjs` が 検査→修復→再検査 で収束（冪等。install/repair/verify を兼ねる）
- SessionStart フック = `setup.mjs --converge`（リポジトリ直接参照・コピー無し）→ main を変えれば全PC追従
- 検証は振る舞い（`claude --version` が返る／keyserve 200＋各ファイル非0／報告 POST 200）
- `bootstrap.ps1/.sh` は30行以下・**ASCII のみ**（PS5.1 の地雷面積をゼロに）

## 進捗
- **Phase 1 完了（2026-09-06）**: `.github/workflows/clean-install.yml`（PR #287）。windows-latest の
  powershell.exe(5.1) で installer を単体コピー実行し、`claude --version` semver / hooks / verify-setup NG を
  振る舞いで検証。**初回緑 1m50s = 空VMで実際に入ることの初の機械的証明**。installer に `-NonInteractive` 新設
- 先行して塞いだ穴（マージ済み）: #248 Claude Code 本体導入＋チェック項目 / #267 単体実行の兄弟依存除去 /
  #285 セッション毎の鍵配布（自己修復・実機で12ファイル全取得を実証）
- **Phase 2 完了（2026-09-09・PR #323 squash merge・origin/main 5a6d8de）**: `tools/setup-manifest.json`（34項目の desired state 宣言・required/optional/manual）+ `tools/setup.mjs`（`--verify`=required NG で exit 1 / `--converge`=検査→修復→再検査2パス・exit 0 固定・fail-open / `--json` / `--home`）。修復は既存CLIのみ再利用（onboarding-sync.mjs --force / --keys-only --force、register-hooks.mjs）。verify-setup.ps1 は8行のASCII委任に縮退（install-orgiast/fleet-poller の呼び出し互換を実測維持・exit code も伝播）。clean-install CI の検証ステップを `node tools/setup.mjs --verify` に置換=クリーンVMで実証
  - **教訓: npm製CLIの .cmd シム**。execFileSync 直接指定は Node 18.20+ が shell 無しの .cmd/.bat を拒否（claude=ネイティブexe は通る・codex=.cmd はNG）。win32 では `cmd.exe /d /s /c "<cmd> --version"` 経由で PATHEXT 解決するのが正解。クリーンマシンCIがこの実欠陥を初回赤で拾った=Phase 1 投資の回収
  - 実測: setup.test 7/7（空HOME/BOM/壊manifest/収束冪等/スキーマ/.cmdシム回帰）、マージ後 origin/main 実ファイルで --verify exit 0、委任ps1 経由 exit 0
- **Phase 3 完了（2026-09-10・PR #334 squash merge・origin/main 6493671）**: `tools/bootstrap.ps1`(30行/ASCII/PS5.1 parse可)・`tools/bootstrap.sh`(26行/ASCII)新規。前提ツール(git/node/claude/codex)確保→repo取得→`node tools/setup.mjs --converge`。register-hooks の SessionStart に `setup.mjs --converge`(timeout60/async)追加=repo直参照なので **origin/main 変更だけで既存PCも配り直し不要で追従**。manifest の `hook:*` 要求を旧 `.claude/hooks/*.ps1` コピー → repo tools の mjs 実体(paths 多候補で Downloads 配下 repo も可)へ正体合わせ(旧 manifest は onboarding-sync が作らない .ps1 を required にしていて収束不能だった)。`settings:setup-converge` 追加。clean-install CI を bootstrap 経由へ置換し **緑(1m11s)**。
  - **CI の落とし穴**: bootstrap は配布正本(main)を clone するため、PR 未マージの manifest/register-hooks 変更を CI が拾えない(初回赤)。→ CI に「PR checkout の `setup.mjs --converge --home` を挟む」ステップが必要。converge の修復が内包する onboarding-sync は常に origin/main へ repo を同期するので、repo を PR ブランチに固定しても意味が無い。
  - install-orgiast.ps1/.sh は selftest-guards/fleet-poller-specs/nightly-schedule のテストが実体参照するため**残置**(配布入口と CI は bootstrap へ移行済み)。旧ファイル廃止+ONBOARDING 等ドキュメント差し替えは Phase 4 と併せて
- **Phase 4 未着手**: 旧 .ps1 フックの自己更新で既存PCを配り直し無しに新方式へ / install-orgiast.ps1 廃止とドキュメント参照の bootstrap 化

## 強制フックの配布パリティ（2026-09-07・kim「他PCは相変わらず手間を掛けさせる」への回答）
kim PC の厳しさ = CLAUDE.md の文章ではなく**応答をブロックする Stop/PreToolUse フック**（Stop 18 / PreToolUse 8 /
UserPromptSubmit 11）。配布側 `register-hooks.mjs` はその一部しか登録しておらず、特に
**`handoff-quality-gate`（手渡し判定強制）と `automation-first-reminder`（頼む前に自動化を試せ）が未配布**。
これが他PCで手間を掛けさせる直接原因。
- 伝播経路: 全PCが SessionStart で `onboarding-sync.ps1` → `register-hooks.mjs --hooks-only`。**ここに足せば配り直し無し**
- A（main 既存・未登録・登録を足すだけ）: handoff-quality-gate / handoff-investigation-gate / negative-claim-gate /
  pretooluse-headless-background / pretooluse-serial-investigation。**stop-gate は既定オフ・kim 承認待ちで登録しない**
- B（kim PC ローカル .ps1 のみ・repo 未収録・.mjs へ移植して配布）: automation-first-reminder / credentials-reminder /
  handoff-detail-guard（今回）、url-format-guard / check-e2e-before-stop / pipe-stage-permissions（次回）
- **絶対条件 fail-open**: 他PCには ledger/env/台帳/Discord token が無い。依存不在・不正 JSON でも exit 0。
  これを外すと他PCのセッションを止めて今より悪化させる
- **PR #312 マージ済み（2026-09-07 13:57Z）**。実装は codex-do の fallback:gemini-cli 経由だったため申告を信用せず全項目を実測:
  register-hooks.test 6 / hook-parity-fail-open.test 5 green、guards 0、**8本すべて空HOME×空stdin×壊れJSONで exit 0**、
  automation-first-reminder 注入 / credentials-reminder 条件付き注入 / handoff-detail-guard は元 .ps1 の3条件で block・
  `[HANDOFF-DETAIL-OK]` で pass。clean-install CI 緑（2m10s）。raw main 実物で 8/8・stop-gate 0・移植3本 HTTP 200 を確認
- 未実測: 他PC（kimko-PC 等）の settings.json に実際に8本が入ったか。次回セッション開始後にフリート台帳で見る
- 次回: 残り3本（url-format-guard / check-e2e-before-stop / pipe-stage-permissions）の .mjs 移植と登録 → **完了（2026-09-09 PR #321）**

## 教訓（今回新規）
- Phase 1 の CI が初回に**自分自身で PS5.1 の日本語地雷を踏んだ**（19秒で落下）→ [[feedback_actions_powershell_run_blocks_ascii_only]]
- codex-do が `executor=fallback:gemini-cli` の回は申告を信用せず全項目を実測で確認した（今回は全部正しかった）→ [[feedback_fallback_executor_report_is_unverified]]

関連: [[project_interaction_time_reduction]] [[feedback_distribution_reaches_which_repo]]
[[feedback_ps1_japanese_needs_bom]] [[project_orgiast_keyserve]]
