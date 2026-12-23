---
name: project-orgiast-keyserve
description: 全PCへ会社共通AIキーを自動配布する keyserve(Vercel・稼働中)と、配布ツールの日次自己更新の仕組み
metadata: 
  node_type: memory
  type: project
  originSessionId: b3eabd97-c865-409e-a2d1-565ee8149282
  modified: 2026-08-30T16:44:35.437Z
---

**全PCのAPIキー自動配布 & 配布ツール自己更新（2026-08-17 稼働開始）**。kim指示「ユーザーの手間ゼロ・ONBOARDINGの自動更新から反映されるように」。

- **keyserve**: `https://orgiast-keyserve.vercel.app/api/keys`（POST専用）。コード= private repo [kimkon1011/orgiast-keyserve](https://github.com/kimkon1011/orgiast-keyserve)、Vercel project `kimkon-s-projects/orgiast-keyserve`。
- **認証**: 各PCが既に持つ Discord コスト webhook を共有秘密に使い、`x-orgiast-ts` + `x-orgiast-auth = HMAC-SHA256(webhook, ts)`（±300秒・timingSafeEqual）。実測: 正=200 / 誤HMAC=401 / ts10分ずれ=401 / GET=405。
- **キーの置き場所**: Vercel env `ORGIAST_KEYS_JSON`（`{"kimi-api.env":"MOONSHOT_API_KEY=…", …}`）と `ORGIAST_SHARED_SECRET` のみ。**配布リポは public なので鍵は平文も暗号文も置かない**。キー追加＝この env を更新するだけで全PCへ自動反映。
- **クライアント**: `tools/onboarding-sync.mjs` の `provisionKeys()`。日次1回・`~/.claude/` に**存在しないファイルだけ** `flag:'wx', mode:0o600` で作成・失敗は握り潰し（SessionStartを止めない）。
- **tools/ 日次自己更新**: 同ファイルの `syncRepository()`。`.git`があれば `git pull --ff-only`、無ければ main.zip から tools/rules-extracted/skills のみ上書き。バックアップは `~/.claude/repo-backups`(3世代)。
- **旧PC向けブートストラップ**: インストール済PCの `~/orgiast-claude-rules/tools/*` は凍結され自己更新も届かない。唯一届く ONBOARDING.md 本文（→各PCのCLAUDE.md）に **§3.0.5** を置き、その環境のClaudeが1回だけ raw を取り直す。**raw CDNは push直後に旧版を返す**ため `?cb=Date.now()` 必須（実測で1回踏んだ）。[[feedback-distributed-script-cache-and-versioning]]

**Why:** Kimi K3 が他PCで使えなかった真因は「鍵が配られていない」だった。今後のプロバイダ追加でも同じ詰まりを起こさないため、鍵配布を人手から外した。[[feedback-minimize-user-work-absolute]] [[project-ai-executor-tools]] [[feedback-model-routing-v2-empirical]]

## 配る値は「新規ファイル」に入れる（2026-08-19 実測・重要）

`onboarding-sync.mjs` の `provisionKeys` は **既存ファイルには絶対に書かない**:

    if (fs.existsSync(destination)) continue;
    fs.writeFileSync(destination, ..., { flag: 'wx', mode: 0o600 });

つまり `cost-reporter.env` のように**全PCに既に存在するファイル**へ新しいキーを配ろうとしても
**永久に届かない**（エラーも出ない）。新しい値を配るときは必ず `~/.claude/<新規名>.env` を作る。

> ⚠️ **この「新規ファイルに入れる」制約は 2026-08-26 の PR #54 で解消**。既存ファイルもキー単位で
> マージ更新されるようになったので、回避用の新規ファイルを作る必要はもう無い。最終節を見ること。

keyserve 側は Vercel env の `ORGIAST_KEYS_JSON` / `ORGIAST_KEYS_JSON_EXTRA`（`{ファイル名: 中身}` の JSON）で持つ。
**追加は EXTRA 側に merge する**（既存値があるので上書きしない。`vercel env` は in-place 更新が無いので
rm→add になる＝必ず事前に値を退避してから行い、後で疎通を確認する）。

**ブートストラップの弱点（2026-08-19 実測）**: keyserve は `ORGIAST_SHARED_SECRET`(primary) と `ORGIAST_SHARED_SECRET_LEGACY` の HMAC でのみ認証する。**secret をローテーションすると、まだ `~/.claude/keyserve.env` を受領していないPCは legacy fallback も一致せず HTTP 401 で全滅**し、以後1本も鍵が降りてこない（百瀬機がこれ。回復には keyserve.env の1行を人が渡すしかない）。ローテーションする時は「未受領PCが残っていないか」を先に確認する。なお **primary secret の値が Discord webhook URL そのもの**なので、これ1本で全社のAPIキー一式（Anthropic/Groq/OpenRouter/DeepSeek/Kimi/Mistral/xAI）が取得できる。webhook は各PCの `cost-reporter.env` にも入っており露出しやすいので、ランダム値へ切り替えて webhook と分離するのが望ましい（kim 判断待ち）。

## 締め出されたPCの回復は enroll トークン（2026-08-20 実装・本番検証済）

上の弱点を2つとも塞いだ。

- **keyserve は秘密を複数本受け付ける**（[keys.js](https://github.com/kimkon1011/orgiast-keyserve/commit/b4f6a77)）。`ORGIAST_SHARED_SECRET_LEGACY` は JSON配列/改行/カンマで**複数指定可**。加えて新規PC受け入れ用の `ORGIAST_ENROLL_SECRETS` を追加。一致したラベル（`primary`/`legacy#N`/`enroll#N`）だけをログに出し、値は出さない。**primary を人手で配るのはもう不要** — 一時トークンを渡せば、そのPCが keyserve.env（=primary入り）を自分で受け取り、使い終わったトークンは env から消せる。
- **回復手順（そのPCで1コマンド）**: `$env:ORGIAST_KEYSERVE_SECRET="<enrollトークン>"` を付けて `node ~/orgiast-claude-rules/tools/onboarding-sync.mjs --force` を実行。1コマンドで repo自己更新→hook登録(BOM除去込み)→鍵一式+keyserve.env 受領 まで終わる。完了判定は `keyserve-status.mjs` が `認証経路: primary / 成功`。渡したトークンは**回復確認後に必ず Vercel env から削除**する。
- **401 は必ず通報される**（[PR #26](https://github.com/kimkon1011/orgiast-claude-rules/pull/26)・`tools/keyserve-alert.mjs`）。`provisionKeys` 失敗時に可視の1行 + そのPCのコスト用 Discord webhook へ24時間1回だけ通報（User-Agent必須・秘密値は含めない）。**ログファイルだけに出す実装が「数日誰も気付かない」の原因だった**＝配布物の失敗は必ず人の見る場所へ出す。[[feedback-distributed-tooling-silent-noop]]
- 実経路の e2e テストあり（`tools/keyserve-alert.e2e.test.mjs`）。ローカルに401を返す keyserve と webhook 受け口を立て、子プロセスで実行して本文・UA・24h抑止を実測（モックではない）。[[feedback-test-under-real-runtime-conditions]]

## 暗号化 env は `vercel env pull` で読み戻せない（2026-08-20 実測・事故寸前）

`vercel env pull` は Encrypted な env の値を**空で返す**（`ORGIAST_KEYS_JSON_EXTRA=""` の26文字だけ）。
vercel CLI に env の in-place 更新は無いので「既存値を読んで merge して rm→add」は**成立しない**。
気付かず実行していたら **全PCへの鍵配布(anthropic/groq/openrouter/kimi 等9本)を丸ごと失っていた**。

**How to apply:** 配布ファイルを追加するときは既存 env を絶対に書き直さず、
**新しい env 変数を足す**（`ORGIAST_KEYS_JSON_EXTRA2`, `_EXTRA3` …）。
`api/keys.js` は `ORGIAST_KEYS_JSON_EXTRA*` を全部 merge するので**コード変更は不要**
（同名キーは後勝ち・JSON として壊れている env はスキップしてログに出す）。
追加後は本番デプロイし、**HMAC で実際に叩いて配布ファイル名の一覧を確認**する
（値は出さない。件数が減っていないことを必ず見る）。

## ローテーションは全PCを恒久ロックアウトする欠陥だった（2026-08-25 実測・修正済）

2026-08-21 に `ORGIAST_SHARED_SECRET` を張り替えた結果、**kim機を含む全PCが 8/23 以降ずっと HTTP 401**
（`~/.claude/hooks/onboarding-sync.log` に連日記録）。真因は `provisionKeys` の
`if (fs.existsSync(destination)) continue;` — **既存の `keyserve.env` は永久に更新されない**ので、
サーバ側で primary を変えた瞬間に全PCが古い秘密で叩き続け、自己回復手段が無くなる。
`ORGIAST_SHARED_SECRET_LEGACY` を置いていなかったので逃げ道も無かった。

- 修正: [PR #43](https://github.com/kimkon1011/orgiast-claude-rules/pull/43)。`keyserve.env` **だけ**は内容が変われば上書き更新する
  （他の配布ファイルは従来どおり既存ならスキップ＝手で編集した鍵を潰さない）。401 かつ `keyserve.env` がある時は
  可視メッセージに「ローテーションされた可能性」を出す。実プロセス経路のテスト4件付き（117/117 green）。
- 復旧手順（2026-08-25 実施・kim 判断は「C: primary張り替え＋一時LEGACY」）:
  ①クライアント修正を main へマージ ②`ORGIAST_SHARED_SECRET` を新しいランダム値へ張り替え
  ③`ORGIAST_SHARED_SECRET_LEGACY` に**各PCが今持っている旧値**（＝旧 primary。実測で cost webhook と同値だった）を一時的に入れる
  ④prod 再デプロイ ⑤未移行PCは legacy で 200 → tools 自己更新後に `keyserve.env` が新 primary へ自動移行
- **`ORGIAST_ENROLL_SECRETS` は削除済み**（2026-08-25・再デプロイ済み）。transcript に平文で残っていた enroll トークンはこれで死んだ。
  削除しても締め出しが起きないのは、全PCの復帰経路が LEGACY 側に確保されているため。
- 疎通の実測（enroll 削除・再デプロイ後）: 新 primary=200/配布10本・legacy=200/配布10本・でたらめな秘密=401。
- **残TODO: LEGACY の削除**。旧 primary は cost webhook と同じ値＝各PCの `cost-reporter.env` に平文で存在するので、
  これが有効な間は「1本で全社の鍵が引ける」状態が続く。全PCが新 primary へ移行したのを確認したら
  `vercel env rm ORGIAST_SHARED_SECRET_LEGACY production -y` → 再デプロイ。
  移行確認は各PCの `~/.claude/hooks/onboarding-sync.log` に `refreshed: keyserve.env` が出ているか、
  `vercel logs` に `auth via legacy` が残っていないかで見る。

**How to apply:** 秘密をローテーションする時は必ず「①クライアントが新値を受け取って**上書き**できるか ②旧値を LEGACY に残したか」を
先に確認する。配布物は「既存ならスキップ」が既定なので、**更新されてほしい値をその既定に乗せない**。

### webhook 経路は封鎖済み（2026-08-26 実測・上の残TODOは解消）

`ORGIAST_SHARED_SECRET_LEGACY` を一度削除したところ全PCが 401 になり、**各PCが実際に持っている
`~/.claude/keyserve.env` の値**を LEGACY に書き戻して復旧した。結果として LEGACY に入っているのは
**ランダム64文字（旧 primary ではない）**になり、Discord webhook では認証できなくなった。

実測（2026-08-26）: 旧秘密(cost webhook)=**401** / 新秘密(keyserve.env)=**200**。
→ 「webhook 1本で全社の鍵が引ける」状態は終了。上の「残TODO: LEGACY の削除」は目的達成済みで、
LEGACY は現状 primary と同値のため**残っていても危険ではない**（消す実益は薄い）。

**判定の教訓**: `keyserve-status.mjs` の `認証経路: primary` は**どのファイルを使ったか**を示すだけで、
その中身が現行かは何も保証しない。LEGACY を外す前は必ず
「旧秘密で叩いて 401 か / 新秘密で叩いて 200 か」を**実際にHTTPで確認**する（表示を完了判定にしない）。
[[feedback_execute_verify_before_done]] [[feedback_stacked_pr_never_reaches_main]]

## 配布 env は全ファイルがキー単位でマージ更新される（2026-08-26・PR #54 マージ済）

発端は古川機で日次コスト通知が届かない件。「webhook が空」ではなく **入っていた webhook
`1508767136301191329` が Discord 側で削除済み**で、しかも**配り直す経路が存在しなかった**。

真因は2段:
1. `provisionKeys` が `if (name !== 'keyserve.env' || 既存===新) continue;` — PR #43 で
   `keyserve.env` だけ上書き対応した際、他の配布ファイルが取り残された。
2. **keyserve はそもそも `cost-reporter.env` を配布していなかった**（配布は kimi-api/groq/openrouter/
   mistral/deepseek/xai/makimono-feedback/anthropic/fleet-sheet/keyserve の10本）。
   `keyserve-status.mjs` が `cost-reporter.env` を読むのは**配布ではなく旧認証のフォールバック**。
   ここを「配布対象」と読み違えると原因究明が丸ごとズレる。

対応:
- [PR #54](https://github.com/kimkon1011/orgiast-claude-rules/pull/54)（main マージ済・CI 141/141）で
  `mergeEnvFile` を導入。配布キーは更新／ローカル専用キーは保持／行順・コメント維持／無変化なら書かない。
  `PRESERVE_LOCAL_KEYS = {REPORTER_LABEL}` は PC 固有なので常にローカル値が勝つ。
- Vercel env に **`ORGIAST_KEYS_JSON_EXTRA_COST`** を新規追加（既存 env は一切触らない）。中身は
  `cost-reporter.env` の `DISCORD_COST_WEBHOOK` **1キーだけ**（`REPORTER_LABEL` は配らない＝各PCの値を守る）。
  名前を `_COST` にしたのは、`api/keys.js` が `ORGIAST_KEYS_JSON_EXTRA*` を**ソート順に merge・後勝ち**するため
  数字付き（`_EXTRA3` 等）より後ろに来て競合時に勝つから。
- 本番同等の E2E で確認: `ORGIAST_HOME` に「死んだ webhook + `REPORTER_LABEL=furukawa-mac` +
  ローカル専用キー」を持つ偽ホームを作り `onboarding-sync.mjs` を実行 →
  `refreshed: cost-reporter.env` / webhook が生存値へ差し替え / ラベルとローカルキーは保持 / 2回目は書き込み無し。
  **検証用の一時ホームには実鍵が降ってくるので必ず破棄する。**

**How to apply:** 「配布物が届かない」系は、①クライアントが上書きするか ②サーバが**実際にそれを配っているか**
の**両方**を確認する。今回は②を確認せず「配布対象のはず」と書いて一度誤診断した。
keyserve の配布実体は HMAC で叩いてファイル名一覧を見るのが唯一の確実な確認方法
（値は出さず、ファイル名と webhook ID の生死だけ出す使い捨てスクリプトで足りる）。
[[feedback_distributed_tooling_silent_noop]] [[feedback_execute_verify_before_done]]

## ~/.claude の鍵ファイルは ACL を絞ってある（2026-08-26）

`keyserve-keys.bak-2026-08-19.json` / `-2026-08-21.json` は艦隊鍵10本の平文コピー。
**`ORGIAST_KEYS_JSON` は暗号化 env で読み戻せないので、これが唯一の可読な復旧用コピー＝消さない。**
稼働中の `*.env` と合わせて18ファイルの ACL から `BUILTIN\Administrators` の継承を除去し
**SYSTEM + 本人のみ**にした（`icacls <file> /inheritance:r /grant:r "<PC名>\<user>:(F)" "NT AUTHORITY\SYSTEM:(F)"`）。
git-bash の `ls -l` が出す `-rw-r--r--` は POSIX エミュレーションで**NTFS の実権限とは無関係**。
Windows で権限を判断するときは必ず `icacls` を見る。
なお `icacls` に裸の `uers` / `SYSTEM` を渡すと名前解決に失敗して全件 FAILED（ACL は無変更）になるので
**完全修飾名で渡す**こと。

## ①(クライアント修正の配布)はコード上完了、kim-PC自身が未着地(2026-08-26実測)

`mergeEnvFile`（keyserve.env含む全配布ファイルをキー単位で上書き更新）と、それを支える
自己修復修正（PR #146 作業ツリー汚染時のzipフォールバック／#166 pullが上流ブランチにしか
効かず main へ届かないまま成功報告するのを塞ぐ／#168 zipが書いた旧配布版を人の作業と
誤認して恒久凍結するのを直す＝main の履歴blobと照合する方式へ）は**すべて origin/main に
マージ済み**。e2eテスト(`onboarding-sync-keyserve-refresh.test.mjs`)で「変更があれば
keyserve.env を上書き」を実プロセス経路で確認済み。→ **秘密ローテーションの①は
コードベース上は完了**、新規PRは不要と判断（2026-08-31 実測）。

**ただし kim-PC 自身がまだこの修正の恩恵を受けていない**:
- `~/orgiast-claude-rules` は `Downloads/orgiast-claude-rules` への **junction**（同一リポ、
  シンボリックリンクではないが実体は1つ）で、現在 `feat/pc-hardware-spec`(befcc71) に停泊し
  **origin/main から85コミット遅れ**。
- 実行中の `tools/onboarding-sync.mjs` は #146 のzipフォールバックはあるが #166/#168 は
  含まない中間バージョン（blob hash が origin/main の版と不一致）。
- `~/.claude/keyserve.env` の最終更新は **2026-08-25 22:43** で6日間止まっている。
- 対話セッションから `node tools/onboarding-sync.mjs --force` を試行 → **autoモードの
  classifierに拒否された**（外部POSTを含むため。マキモノ出品と同じ既知パターン）。
  → 対話セッションでは強制実行できない。**夜間cron(03:20, classifier対象外)経由でのみ
  自己修復が走る**前提を崩さないこと。

**How to apply**: ②(全PCが新しい秘密を受け取ったことを確認)に進む前に、まず
kim-PC を含む全PCの `~/.claude/hooks/onboarding-sync.log` に「新しいhashでのupdated」
または「refreshed: keyserve.env」が出ているかを確認する。夜間cronが実際に origin/main まで
追いついたかは `git -C ~/orgiast-claude-rules rev-list --count HEAD..origin/main` が
0になっているかで判定する（ログの「updated repository」表示だけでは追いついた保証にならない
＝[[feedback_execute_verify_before_done]]）。[[feedback_distribution_reaches_which_repo]]

## 未 enroll の新規PCは「ローテーション被害」と誤診しやすい(2026-08-31 実測)

nishi-PC (DESKTOP-04U31RG) の401アラートを auto-session で診断。keyserve本番の実ログ
(`vercel logs <deployment-url>`)を見ると直近は `auth via primary` の成功のみで
**`legacy` 経由の成功が1件も無い** — これは「旧秘密を持つ既存PCがローテーションで締め出された」
(過去の8/21・8/25事故)とは別パターンで、**一度も `keyserve.env` を受領したことが無い新規/未 enroll PC**
のサイン。アラート文言「`~/.claude/keyserve.env` が未受領の可能性があります」とも一致する。

この場合、`ORGIAST_ENROLL_SECRETS` は2026-08-25に安全のため削除済み([[project_orgiast_keyserve]]内
「webhook経路は封鎖済み」節)なので、**プレーンな `onboarding-sync.mjs --force` では直らない**
(secretが primary/legacy のどちらとも一致しないため401のまま)。正しい復旧は enroll トークンの
再発行が必要: ①Vercel env に一時 `ORGIAST_ENROLL_SECRETS` を追加 →②`vercel --prod` で再デプロイ
(env追加は既存デプロイに自動反映されない)→③対象PCで `$env:ORGIAST_KEYSERVE_SECRET="<token>"` を
付けて `--force` 実行→④`keyserve-status.mjs` で `認証経路: primary` を確認→⑤enrollトークンを削除して再デプロイ。

**auto-mode classifierが `vercel env add`(本番env書き込み)を自動実行不可でブロックする**ことを実測
(`--force`の外部POST拒否と同じパターン)。この復旧は**対話セッションでの人間承認が必須**、
auto-sessionだけでは完結できない。診断(ログ実測での legacy/primary 判定)までは無人でできるが、
書き込みは常に人間承認待ちになる。

**How to apply**: keyserve 401 アラートを見たら、まず本番ログで直近の成功が `primary` か `legacy` かを見る。
`legacy` 経由の成功が皆無なら「未 enroll の新規PC」を疑い、プレーン `--force` を勧める前に
enrollトークンの再発行が要ることを人に伝える。[[feedback_secret_rotation_needs_client_refresh]]

## 索引の要約
- 配布envはキー単位マージ更新、旧制約解消
- ①(クライアント修正)はコード完了・kim-PCは未着地(branch drift 85コミット・classifier拒否)
- nishi-PC 401は「ローテーション被害」ではなく「未enroll新規PC」。enrollトークン再発行が必要・本番env書き込みはclassifierが自動化不可(人間承認必須)

## 2026-09-09 keyserve側健全性実測（fleet-sheet.env 未着の調査完了）

- **keyserve に欠陥なしの実測**: 本番 /api/keys は primary 認証で 200・配布12ファイルに fleet-sheet.env 含む。サンドボックスホーム(keyserve.env のみ)で `onboarding-sync.mjs --keys-only` を走らせると fleet-sheet.env が FLEET_SHEET_URL/TOKEN 付きで provisioned = PR #285 自己修復の end-to-end 成功。本番デプロイは最新(bd7493b 相当)。
- **Vercel 本番ログで 401 ゼロ**（Sep08 15:27〜の保持分・全 POST 成功"auth via primary"）。**「鍵が届かない」問題を keyserve 401 のせいにする前に必ず本番ログを見る**。確認手段: `~/Downloads/orgiast-keyserve` が Vercel link 済み(kimkon1011)なので `vercel ls --prod` → `vercel logs <url>`。
- fleet-sheet.env 未着の主因はクライアント側(旧フックは鍵0配布・導入時1回のみ)=PR #285 解消済み。サーバ側構造要因: ORGIAST_KEYS_JSON_EXTRA 追加機構は 2026-09-02(2bd1a6c)導入で、それ以前導入PCへは追加ファイルが自動届きしなかった。
- **作業用999 (installed-pending)**: 2026-09-09 04:05 仍未報告・keyserve へのリクエスト自体が無い → 401 ではなく**電源off/ポーラー未稼働**。機械側からの調査は不可能、物理確認のみ残。
