---
name: project_makimono_agent_integration
description: マキモノ(自社の指示書マーケット)を全PCのClaude Codeが自動参照・session-closeで自動出品する仕組み。ツール3本+hook+skill配布
metadata: 
  node_type: memory
  type: project
  originSessionId: 1d4b15d5-5f8f-4150-a4e8-ecf4e1c12f7b
  modified: 2026-09-03T20:32:24.336Z
---

**目的**: 開発時に「ゼロから設計」させずマキモノの完成済み指示書を読ませてトークンを削り、セッション終了時は汎用ノウハウを自動出品する。全PCへ自動配布（2026-08-19 稼働、kim決定=全PC完全自動・価格は常に無料）。

**マキモノAPI（実測）**: 参照は認証不要 `/api/v1/search` `/api/v1/files/{slug}` `/api/v1/files/{slug}/raw`(有料は402) `/api/v1/categories`。出品は `POST /api/v1/keys {email}` → apiKey（**メールに対して決定的＝再発行しても同じ値。冪等に自動発行できる**）→ `POST /api/v1/listings` に `Authorization: Bearer`。必ず `status:pending`（審査キュー）で即公開されない。`POST /api/v1/report {slug,savedTokens,model}` は認証不要。案内は https://makimono-md.vercel.app/llms.txt と /docs/api。

**実装（orgiast-claude-rules）**: `tools/makimono-search.mjs`（全件取得+ローカル採点、24hキャッシュ、`--raw`/`--report`/`--categories`、`export findRelevant`）／`tools/makimono-gate.mjs`（UserPromptSubmit hook。実装依頼を検知し score>=3 の候補3件を注入、1セッション3回まで、slug重複回避、失敗は必ず exit 0）／`tools/makimono-publish.mjs`（キー自動発行→`~/.claude/makimono.env` 600、送信禁止スキャン、本文sha256で重複出品防止、`~/.claude/makimono-submissions.json` にログ）。skill = `makimono-search`、`session-close` に「## 4. マキモノへ出品」。ONBOARDING §1.19。

**マキモノAPIの実挙動（2026-08-19 UTF-8で正しく再計測）**: 以前ここに「`q`の複数語ANDで0件」「`category=`が常に0件」と書いたのは**私の計測ミス**（Git Bash 経由の curl が日本語を CP932 で送っていた）。**日本語クエリの検証は Node の URLSearchParams 等でUTF-8を保証して行う**。正しく叩くと `q=Discord 通知`→6件(1位 discord-daily-report)、`category=業務自動化`→7件、`tag=`/`free_only`/`price_max`/`max_content_tokens` はすべて正常。

**実在する制約は2つ（マキモノ側で直す価値あり）**: ①`q` は助詞込みの全語ANDなので**依頼文をそのまま渡すと必ず0件**（llms.txt と /docs/api は「作りたいことをそのままクエリに入れられます」と案内しており実装と食い違う） ②`sort=roi`/`savings` が関連度を捨て、同じ `q=Discord 通知` で1位が pdf-invoice-extract（discordも通知も無関係）になる（docs は「roi が高い1件を選べ」と指示しているのでエージェントは必ず踏む）。既定(popular)なら1位は正しい。加えて `q=通知` でメタに「通知」が無い出品もヒットする＝本文全文までマッチ対象で弱い一致が混ざる。→ クライアント側は `q=`空+limit=200 の全件取得＋ローカル採点で回避済み（依頼文をそのまま扱えるようにするため）。

**出品の一般化が絶対条件**: 送信禁止スキャン（社名/メール/電話/APIキー/webhook/Sheets・Drive ID/`C:\Users\<名>`/社内ドメイン）に当たると送信せず `~/.claude/makimono-drafts/` へ退避し exit 2。プレースホルダ（example.com/`<...>`）は許可。**スキャンは最後の砦で設計ではない**（書く時点で一般名にする）。

**マージ済み・配布検証済み（2026-08-19 21:20 JST 実機）**: PR #22 = commit 6bec8c1 で main にマージ完了。`hook-selfcheck.mjs` の `REQUIRED_HOOKS` に `makimono-gate.mjs` は**登録済み**（欠落は自動再登録される）。`register-hooks.mjs` にも登録あり。selftest は 6bec8c1 の隔離worktreeで **31件 ALL PASS**（マキモノ7件含む）。3ツールを実機実行して確認: `--categories`(8カテゴリ) / 検索(依頼文そのままで的中) / `--raw` 無料=本文・有料=購入ページのみで本文出さず / スキャナは8種の秘匿値を全検出しAPIキーとwebhookは stdout で `***REDACTED***` / 汚れたまま `--submit` は送信せず下書き退避 exit 2 / `--price 980` は拒否 / 実出品3件すべて `status:pending`。全ツールが `ORGIAST_HOME` を尊重し本物の `~/.claude` を汚さないことも確認済み。raw配信も検証: 10ファイルが main の HEAD と md5一致・機能マーカー8件grep OK（`?cb=` 付きで確認）。**このセッションで再検証・再PRの必要はない**。

**CLI表記の注意**: `makimono-publish.mjs` のドライランは `--dry`（`--dry-run` ではない）。`--help` は未実装で `--file が必要です` を返すだけ。モードは `--submit` / `--scan` / `--ensure-key` / `--list`。

**初出品**: sub_cb39b61d「AIに指示書マーケットを自動参照させ、終了時に自動出品させるMD」pending。

**審査キューが一度も処理されていなかった（2026-08-27 実測・PR #77）**: kim 指摘「毎回ペンディングになっている」を調べた結果、
**API出品58件に対し、公開中19件のうち本文sha256が一致するものは0件**。公開中の巻物はすべて別ルートで作られており、
**API経由の出品は1件も公開に至っていない**。承認UIはマキモノ本体側にあり、本体リポは**このPC・kimkon1011のGitHub・
kimのVercel(kimkon-s-projects)のいずれにも無い**（kim曰く別PC）。公開APIに承認/状態問い合わせのエンドポイントは無く、
`/api/v1/listings` は POST 専用（`/api/v1/submissions` `/api/v1/me` `/api/admin/*` はすべて404）。

- 対処1（このPCで完結）: `makimono-publish.mjs --check`（出品ログ×公開一覧をタイトル正規化一致で突合・`--json`・
  `--stale-days` 既定3・`--notify` は stale≥1 のときだけ Discord へ投稿・**常に exit 0**）。`--submit` 成功後に自動実行。
- 対処2（ルール化）: session-close skill と ONBOARDING §1.19 で**「出品して pending と報告して終わる」を禁止**し、
  滞留件数まで報告に含めさせる。
- 対処3（本体PC向け）: `docs/makimono-auto-approve.md`。信頼済み出品者メールからの出品だけ自動承認／
  `GET /api/v1/listings/{submissionId}`／滞留の一括承認。**第三者出品と秘密情報スキャンは緩めない**。
  リポは全PCへ配布されるので、本体リポがあるPCで Claude を開けばそのまま実行できる（冒頭に「無ければ何もしない」判定）。

⚠️ **突合は best-effort**: 承認時にタイトルが改名され本文も編集されるため、タイトル一致でしか判定できない
（sha256 一致は0件だった）。厳密判定には対処3の状態問い合わせAPIが要る。
⚠️ 滞留57件には**同趣旨の重複**がある（例「GitHub Actions の課金分を実測して削る手順（cron統合ダイエット）」と
「…実測ベースで削る」）。一括承認の前に間引く。

**このPC(kim-PC)は §0 で確定的に落ちる。§6-1 を再試行しない（2026-08-28 再判定）**: `docs/makimono-auto-approve.md` §6-1（信頼済み `mkt_` キー発行＋keyserve `ORGIAST_KEYS_JSON` 更新）は
**署名シークレットが本体側 Vercel env にしか無い**ため、本体リポを持たないPCでは原理的に実行不可（無署名キーを作れば §6-3 の禁止事項に該当）。
このPCでの実測: `md-market` ディレクトリ無し／`api/v1/listings|submissionId` の grep 該当は出品側 `tools/makimono-publish.mjs` とそのテスト・`repo-backups/` の3世代コピーのみ／
`.vercel/project.json` 全走査17件に `makimono-md` 無し。**keyserve は一切変更していない**。
⚠️ **§0 の grep は偽陽性を出す**: `%TEMP%/makimono-host-*/repo/app/api/v1` が13個あり `find -path "*api/v1*"` に引っかかるが、
中身は `package.json` が2バイト・`.git` 無し・`.vercel` 無しの**テスト用スキャフォルド**（`makimono-publish.test.mjs` の残骸）。
ディレクトリ名だけで本体と判定せず、必ず `git remote -v` と実体を見る。

[[project_makimono_sns]] [[feedback_distributed_tooling_silent_noop]] [[feedback_split_sessions_per_task]]

**承認の自動化は「本体PCが自分で気付く」形にした（2026-08-28・PR #88 マージ済み）**: 滞留は66件(3日超34/最古8日/0日14＝毎日増加中)。
公開APIに承認経路は**無い**ことを再実測（`GET /api/v1/listings/{id}` 404 / `POST /api/v1/admin/approve` 404 /
`/api/v1/me` `/api/v1/submissions` `/api/v1/publish` `/api/v1/moderation` すべて404。書けるのは出品と鍵発行だけ）。
makimono-md は **kim の Vercel(kimkon1011=kimkon-s-projects, 全23プロジェクト)に無い**＝別アカウントのデプロイ。
このPCは D:\ E:\ 含む10ルートを完走して `absent` 確定。**したがってこのPCからサーバ側の自動承認は実装できない**。
- `tools/makimono-host-detect.mjs`(SessionStart hook): 本体リポがあるPCでだけ `docs/makimono-auto-approve.md` の
  実行を指示する。`~/.claude.json` の projects と `~/.claude/projects/*/*.jsonl` の cwd を最優先で探索し、
  予算(全体4s/ルート1.5s)で打ち切ったルートは**次セッションで続きから**走査する。走査未完了の間は absent と確定させない。
- `makimono-publish.mjs --notify` は stale の submissionId 集合が変わった時だけ投稿（同一通知が Discord へ4連投されていた）。
  7日で1回リマインド、`--force-notify` で強制。
⚠️ 残る唯一の未知数は**どのPC/誰のアカウントが makimono-md を持っているか**。そのPCで Claude Code を開けば hook が自動で着手する。

**解決: 自動承認が本番稼働し滞留が解消（2026-08-28・別PC実装 + PR #106）**: 本体リポ(`md-market`/Vercel `makimono-md`)を持つPCの Claude が
hook の指示で実装・本番反映し、**滞留94件中93件を一括承認して公開**（1件は重複でスキップ）。**公開中の巻物 19→112件**（このPCから公開APIで実測）。
状態問い合わせAPI `GET /api/v1/listings/{submissionId}` も稼働（自分の出品=200で status/slug、架空ID=404を実測）。
- **本体側は指示書から意図的に逸脱した。この判断が正しい**: `POST /api/v1/keys` は**メール所有確認なしで誰にでもキーを発行する**ため、
  「メール一致だけで自動承認」だと第三者が自社ドメイン名義で自動公開できた。→ **別シークレット署名の信頼済みキー `mkt_` を必須**にした。
  「自社メールを騙った通常キー→pending 止まり」を本番で実測確認済み。**署名なしのメール一致方式へ戻さない**。
- 出品側(PR #106): `~/.claude/makimono-trusted.env` の `MAKIMONO_TRUSTED_KEYS`(メール→キーのJSON)から自分のメール分を選び旧キーより優先。
  keyserve に1回入れれば全PCへ自動配布され**鍵の手渡しが不要**。不在/壊れたJSON/空値は旧キーへ静かにフォールバック、キー値はログに出さない。
  `--check` は状態APIベース(最大4並列・8秒)に変更しタイトル一致の best-effort を廃止（個別失敗時だけ従来方式へ）。`rejected` を独立集計し stale から除外。
- **正本を「実装済み・再実装しないこと」に書き換えた**。SessionStart hook の文言も「残作業(§6)だけ実行・§1〜§3は作り直さない」に変更。
  これをやらないと hook が本体PCに毎セッション「実装せよ」と指示して作り直し事故になる（配布した指示は完了後に必ず状態を書き戻す）。
- 残: ①本体PCが信頼済みキーを keyserve の `ORGIAST_KEYS_JSON` へ投入（本体PCだけが実行可能）②フォーム経由10件は第三者出品なので人が個別承認。
- 配布クライアント `provisionKeys` は **`mergeEnvFile` で既存ファイルもキー単位更新する**（「既存ファイルには届かない」旧制約は解消済み・実装確認）。
- **出品前の重複ゲート実装済み**（2026-08-30 / PR #156）。`findSimilarPending()` が審査待ちと題名を照合し、
  近似があると `--submit` は exit 2。しきい値 0.3 は審査待ち31件の再生で決定 → [[feedback_makimono_dedupe_misses_pending]]
- **【kim承認済 2026-08-30】出品の送信は夜間バッチへ移す**（未実装・次セッションの着手候補）。
  `--force` 付き外部POST が auto の classifier に**決定論的に**止まり、そのたび kim が permission mode を
  手で落としていたため。設計は「対話セッションが `--queue` で判断ごと記録 → 夜間バッチが `--drain-queue` で送信、
  新しい近似が出ていたら送らずキューに残して報告」。**バッチに押し切りフラグは持たせない**（ゲートは弱めない）。
  A/B/C のうち「誤検知を減らす」「settings.json に許可ルール」は不採用 → [[feedback_auto_mode_blocks_external_exfil_post]]

**却下(reject)APIは存在しない。承認APIは進捗しているが依然このPC/アカウントからは実行不可（2026-09-01 auto-session 実測）**:
`GET /api/v1/listings?status=pending` → **405**（404ではない＝ルート自体は存在するがGETハンドラ未実装、§7は依然未完）。
`POST /api/v1/admin/approve` → **401** `{"ok":false,"error":"unauthorized"}`（2026-08-28時点は404だったので**本体PC側で新規実装され本番稼働した**ことが判明。ただし `MAKIMONO_ADMIN_TOKEN` は本体Vercel env限定でこのPCには配布されていない＝叩けない）。
`POST /api/v1/admin/reject` と `/api/v1/moderation` → **404**（reject専用APIは無い。審査は承認UI側で「却下」操作をする設計と推測されるが未確認）。
**結論は 2026-08-28/08-31 と同じ**: 42件飽和・3日超6件の審査落とし作業は、本体リポ（md-market、未特定の別PC）を持つ人間 or そのPCのClaude以外には実行できない。kim 自身が対象IDを指定している時点でこれは「Claudeへの作業指示」ではなく「まだ本体PCの所在確認 or kim本人のUI操作待ち」の未決事項として扱う。
[[feedback_makimono_dedupe_misses_pending]]

**2026-09-04時点も sub_58a6f22d は同じ理由でpendingのまま（このPCから見て変化なし）**: API直叩きで実サーバー側`pending`を再確認、公開194件との突合でも重複なし。原因は不変で「このPC(kim@orgiast.jp)が旧`mk_`キーのままで`makimono-trusted.env`未配備」。**この件は少なくとも2026-09-02/09-03(2回)/09-04の4回、独立したheadless auto-sessionが同じ結論に再到達している**（next-session.mdのTODOが解決マーク後も同文言で再出現するため）。次に見るセッションは①ここを読んだら再調査せず、②対話セッションで`onboarding-sync.mjs --force`を試すか（headlessではauto mode classifierにブロックされ試行不可、2026-09-04実測）、③本体PC側の対応(§6-1)を待つ、のどちらかだけ書けばよい。next-session.mdへ同一TODOを無条件で復活させる生成ロジックがあるなら、そちら（TODO生成側）を直す方が本筋の可能性がある。
