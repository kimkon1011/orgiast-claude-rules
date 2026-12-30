# codex_model_auth_mismatch 修正仕様（codex-do 委任用・完全自己完結）

起票: [delegation-health:codex_model_auth_mismatch]（2026-12-23・medium・2件）
完了条件: ①再現テストを追加して `node --test` が緑 ②翌日の delegation-health.json に同 id が出ない
本書は実装委任のための完全な設計書。委譲先は本書の §3〜§6 だけを実行し、調査をやり直さない。

## 1. 実測した根本原因（2026-12-25 夜間セッションで実物確認済み）

失敗行（`~/.claude/executor-usage.jsonl`・全5行・うち直近24h窓で2行が起票対象）:

```
t=2026-12-23T15:50:02Z model=codex-cli/gemini-2.5-pro lane=auto_neon exit=1 secs=9.6
  stderrTail: "pro' model is not supported when using Codex with a ChatGPT account."
（16:57 / 19:16 / 19:17 / 19:17 も同文・cwd は auto-session-repo / Desktop / nightly-repo）
```

原因連鎖（HP=このPCで実測）:

1. `probeChatGptAuth`（tools/codex-do.mjs:194）は win32 で **WSL 側 auth.json だけ**を読む。
   この PC は WSL 不在（BIOS VT 無効・`wsl -l -v` がヘルプ文言のみ）→ distro が取れず
   **`null`（判定不能）を返す**。実測: `probeChatGptAuth({})` → `null`。
2. `decideCodexLane`（同:228）のガード `chatgptAuth === true`（同:267）が発動しないまま
   `auto_neon`（gemini-2.5-pro）等が選ばれる。
3. 一方 launchCodex（同:2456〜）は WSL 不在なら **Windows ネイティブ codex**（同:2540〜）で起動し、
   そちらは `C:\Users\test\.codex\auth.json` で認証する。実測: 同ファイルは
   `OPENAI_API_KEY` が空文字・`tokens{id_token,access_token,...}` あり＝**ChatGPT アカウント認証**。
4. ChatGPT アカウントでは独自モデル名（sol/astra/neon=gemini-2.5-pro/cheap=mistral）は
   400 "not supported when using Codex with a ChatGPT account" で確実に拒否される
   （2026-09-21 実測・コメント既記載）。

つまり **probe が読む auth.json（WSL）と、実行時に使われる auth.json（Windows ネイティブ）が別**で、
WSL が無い PC では probe が必ず null に落ちる。`--force-native` 時だけ従来から Windows 側を読む
（同:216-218）ので、不整合は「WSL探査→ネイティブへ起動フォールバック」の組合せだけで起きる。

## 2. 修正方針（判定の正本は Windows 側 auth.json）

- `lib/codex-wsl-auth-sync.mjs` は起動時に **Windows→WSL へ** auth.json を複写する（Windows 側が
  その PC の最終ログイン＝正本）。WSL が無ければネイティブ codex が Windows 側を直接使う。
  どちらの起動経路でも **Windows 側 auth.json が実効アカウント**なので、WSL 探査で
  ChatGPT が確定しないときは Windows 側を読む。
- 保守方向は「偽陰性（chatgpt なのに null）の排除」を優先する。true の誤検出は
  既定モデル（gpt-5.6-terra・両認証で動作）へ倒すだけで実害無し。null の誤りは 400 と起票が続く。

## 3. 修正設計（tools/codex-do.mjs の probeChatGptAuth）

引数・戻り値・`CODEX_DO_AUTH_MODE` 上書き・非 win32 / forceNative 経路はすべて不変。変更は
win32 && !forceNative の WSL 経路のみ:

1. 先頭で共通の読取クロージャを用意する:
   `const readNativeAuth = () => detectChatGptAuth(read(path.join(home, '.codex', 'auth.json'), 'utf8'));`
   （`read`/`home` は既存の `readFileImpl || fs.readFileSync` / `homeDir || os.homedir()` を
   関数冒頭で1回だけ評価して使い回す。読取例外は外側の try/catch に任せず
   `try { ... } catch { return null; }` で包み、ファイル無し時も null にする）
2. WSL 探査の既存3つの `return null`（`listed.status !== 0`・wsl2 distro 無し・cat の
   `probe.status !== 0`）を `return readNativeAuth()` に置き換える。
3. `detectChatGptAuth(probe.stdout)` の結果は:
   - `true` → 従来どおり `return true`（WSL 側で確定ならそれでよい）
   - それ以外（false/null）→ **Windows 側の結果を優先**: `return readNativeAuth() ?? wslResult;`
     （Windows 側が true/false ならそれが実効アカウント。Windows 側が読めない null のときだけ
     WSL 側の false/null をそのまま返す）
4. 関数頭のコメント「読めない・判定できない場合は null を返し…安全側」を上記方針の文言へ書き換える
   （「WSL 不在の PC ではネイティブ起動に落ちるため Windows 側 auth.json をフォールバックとして
   読む。2026-12-23 実測: WSL 不在の HP で auto_neon が ChatGPT アカウントのネイティブ codex に
   400 で拒否された」を1行で残す）。

decideCodexLane は修正不要（`chatgptAuth === true` ガードは auto 全 reason で既に効く。
実測: `decideCodexLane({lane:'auto', promptText:'市場調査と分析レポート', chatgptAuth:true})`
→ `{reason:'chatgpt_auth_default:auto_neon'}`）。

## 4. テスト計画（tools/codex-do.test.mjs）

既存テスト「probeChatGptAuth: WSL 側の distro 一覧・cat が失敗したら null(既定sol維持)」は
修正後は Windows 側読取へ落ちるため、`readFileImpl`（例外を投げる）と `homeDir` を注入して
「WSL 失敗＋Windows 側も読めない→null」の意図を保つ（実機 auth.json を触らせない。ファイル冒頭の
既存コメントの趣旨「テストを回すマシンの実際の認証状態に依存して非決定的に壊れる」に同じ）。
sub-test 3件（distro一覧が失敗 / distroが1件も無い / cat が失敗）とも `readFileImpl: throwing` を追加。

新規テスト（すべて spawnImpl・readFileImpl・homeDir・env:{} を注入し実機に触らない）:

| ケース | spawnImpl | readFileImpl(Windows側) | 期待値 |
|---|---|---|---|
| WSL一覧失敗＋Windows側chatgpt | 常に `{status:1,stdout:''}` | chatgpt tokens JSON | `true` |
| wsl2 distro無し＋Windows側chatgpt（HPの再現） | `-l` が `{status:0,stdout:'  NAME...VERSION\n'}`（行無し） | chatgpt tokens JSON | `true` |
| WSL cat失敗＋Windows側chatgpt | `-l` 成功・`-d` cat が `{status:1}` | chatgpt tokens JSON | `true` |
| WSL apikey＋Windows側chatgpt（アカウント乖離） | WSL auth に `OPENAI_API_KEY` | chatgpt tokens JSON | `true` |
| WSL apikey＋Windows側apikey | WSL auth に `OPENAI_API_KEY` | apikey JSON | `false` |
| WSL chatgpt＋Windows側読取不可 | WSL auth に tokens | 例外 | `true`（WSL確定優先） |
| WSL失敗＋Windows側読取不可 | 常に `{status:1}` | 例外 | `null` |

decideCodexLane の表テストに1行追加（起票行の再現）:
`['chatgpt auth overrides auto neon', { chatgptAuth: true, promptText: '市場調査と分析レポート' }, undefined, 'chatgpt_auth_default:auto_neon']`

CLI 経路（既存テスト「CLI: ChatGPT アカウント認証では dry-run が…」に追加）:
`run(['--dry-run', '市場調査と分析レポート'], { env: { CODEX_DO_AUTH_MODE: 'chatgpt' } })` が
`lane=chatgpt_auth_default:auto_neon` かつ `model=既定\(codexのデフォルト\)` を出力すること。

## 5. 検証手順（実装後に必ず全て実行）

1. `node --test tools/codex-do.test.mjs`（まず対象ファイルだけ）
2. `node --test tools/*.test.mjs`（全体緑。CI の Windows test ジョブと同水準）
3. 実機での再現が消えたことを実測（この PC=HP は WSL 不在＋Windows側 chatgpt）:
   `node -e "import('./tools/codex-do.mjs').then(m=>console.log(m.probeChatGptAuth({})))"` →
   修正前 `null`、**修正後 `true`**
4. `node tools/codex-do.mjs --dry-run "市場調査と分析レポート"` →
   stderr に「chatgpt_auth_default: ChatGPTアカウント認証のため…」・stdout の
   lane= が `chatgpt_auth_default:auto_neon`（env 無しの実機プローブで出ること）
5. ブランチ `auto/20261225-codex-model-auth-fix` を main から切り、変更ファイル
   （tools/codex-do.mjs・tools/codex-do.test.mjs のみ）をパス指定で add・commit・
   `node tools/pr-land.mjs --title "fix(codex-do): WSL 不在でも Windows 側 auth.json で ChatGPT 認証を検出し model_auth_mismatch を止める" --body-file <本文>` で automerge 着地。
6. マージ後、~/.claude/next-session.md の当該TODOを `~~…~~ → ✅ <日付> 完了（PR #N）` へ行単位置換し、
   翌晩の delegation-health.json に `codex_model_auth_mismatch` が出ないことを次セッションで確認
   （24h窓から旧5行が抜ける＋新規発生が止まることで消える）。

## 6. 委任の実行方法（次セッションの最初の数分で）

この PC は ChatGPT アカウント認証のため、**委任 codex 自身も既定モデルで動かすこと**
（env 無しだと auto_neon/default_sol → ネイティブ codex が 400 で落ち、まさに本バグを踏む）:

```bash
CODEX_DO_AUTH_MODE=chatgpt node tools/codex-do.mjs "docs/delegation-codex-model-auth-mismatch-spec.md の §3 修正設計・§4 テスト計画・§5 検証手順に従って tools/codex-do.mjs の probeChatGptAuth を修正し、tools/codex-do.test.mjs に再現テストを追加して node --test を緑にせよ。§6 の委任実行方法とガードレールを守れ。調査は本書に実測済みのため不要。" --cwd "C:\Users\test\.claude\auto-session-repo" --origin unattended --timeout <セッション残り秒より短い値>
```

### ガードレール（委任文にこの節を引用させること）

- 本書（仕様書）を編集しない。再委譲しない。他AIへ逃がさない。
- テストの期待値を緩めない・既存テストを削除しない。§4 の表の期待値は変更不可。
- tools/codex-do.mjs・tools/codex-do.test.mjs 以外に触らない（docs も作らない）。
- `git add -A`・`git commit -a` は禁止。変更ファイルだけパス指定で add する。
- CODEX_DO_AUTH_MODE は子 codex 用の環境変数であり、コード側で読むものではない（既存の上書き経路を流用するだけ）。
- 完了主張は §5 の各実測コマンドの出力で裏付ける。

## 7. この起票を閉じる条件の補足

delegation-health-check.mjs 側の分類・起票ロジック（CODEX_MODEL_AUTH_MISMATCH など）は
本件では正しく機能しているため変更しない。修正は codex-do 側の予防のみ。
