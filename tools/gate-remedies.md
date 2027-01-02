# deny ゲートの復旧手順

値そのものは記載しない。取得: `node tools/onboarding-sync.mjs --keys-only --force`。

## tool-stall-park-gate

エラーのアカウント・ワークスペース・ホストを確認し、別アカウント・既存セッション・別PCの認証の複製・APIを試す。試した結果を本文に `[TOOL-STALL-ROUTES: 別アカウント=失敗; 認証の複製=失敗]` のように2件以上記載する。
2026-12-19 21:00 JSTまでは警告。その後はStopで差し戻す。`TOOL_STALL_PARK_GATE=off` で無効にできる。

## account-ledger-gate

Stop gate: そのターンにブラウザ操作または登録画面 URL とアカウント作成文があり、保存・別環境サインイン・台帳のカードが揃っていない場合に停止する。他の AI によるアカウント作成を報告するだけなら warn とする。

- パスワードを正規の保存先へ保存し、credentials 一覧で対象ドメインが1件以上あることを確認する。
- 作成時のセッションを使わない新しいブラウザで、保存ログインだけでサインインできることを確認する。
- `node tools/ai-account-ledger.mjs add …` を実行し、続けて `prove …` で保存証拠と別環境サインインの証拠を記録する。
- `node tools/ai-account-ledger.mjs check` が exit 0 になることを確認してから終了する。
- 停止するには `ACCOUNT_LEDGER_GATE=off`、警告だけにするには `ACCOUNT_LEDGER_GATE=warn` を設定する。

正本: RULES-MASTER「AI が外部アカウントを作ったら、同じ作業の中で『保存 → 別環境サインイン → 台帳』まで終える」。

## unrequested-automation-gate

PreToolUse gate: 人へ自動で届く通知と定期実行を同時に新設する変更を、依頼元の記録がない場合に block する。

- 依頼済みなら、同じ追加ブロックへ `REQUESTED-BY: <依頼者> YYYY-MM-DD` または `<依頼者> 指定 YYYY-MM-DD` を記録する。
- 依頼が確認できない場合は実装せず、kim に可否を確認する。
- ログ出力や内部処理だけの定期実行、手動送信だけの変更は対象外。

## external-channel-unmonitored-gate

LINE・Discord・Beeper などで返信を待つ約束を応答文から検出する。ゲート自体は監視の登録状況を照合しない。

- 対象チャネルとスレッドの監視を確認し、未登録なら `tools/auto-progress-external-check.mjs` を check に指定して auto-progress に登録する。
- 登録済みなら重複登録せず、確認した監視対象と登録結果を報告する。
- 詳細: `docs/x-0045-missing-gates.md` 優先3「外部チャネル未監視型」

## silent-check-failure-gate

Stop gate: auto-progress check の応答に障害信号（exit code 1以上／MODULE_NOT_FOUND）が含まれているのに成功を主張している場合に warn する。

- 対象の check の実行ログで終了コードとエラー内容を確認する。実行に失敗していたら原因を修正し、再実行の結果を確認してから報告する。
- 本当に成功している場合は、障害信号が誤検出である根拠を応答に含める。
- 詳細: `docs/x-0045-missing-gates.md` 優先1「見張りの沈黙故障型」

## stale-worktree-gate

実行元のパスが `auto-session-repo`、`wt-*`、`orgiast-main`、`Downloads/orgiast-claude-rules` に該当すると、定期ジョブ以外のコマンドも制限される。

- block されたら、cwd を nightly-repo に変更して再実行する。
- 意図的に別ツリーで実行する必要がある場合は、読み取り専用コマンド／管理操作／dry-run に限定する。
- 詳細: `docs/x-0045-missing-gates.md` 優先2「実行元ツリー固着型」

## calendar-external-guest-gate

社外のメールアドレスをカレンダーの参加者（attendees）に追加する Calendar MCP / Bash / PowerShell の操作をブロックする。社内（@orgiast.jp または config/staff-addresses.json のアドレス）のみ通す。

- 承認マーカーによる解除はしない。社外 attendee を取り除き、社内参加者だけで再実行する。外部 payload を使う場合も参加者を検証可能な形にする。
- 社外の人への案内は `node tools/gmail-draft.mjs --user <アカウント> --to <宛先> --subject "..." --body-file <本文>` でメール本文に日時と会議URLを書いて送る
- 例外はない（従来型の「ゲートをskip」方式は未実装）

## askuser-selfcheck-gate

質問前に既存権限でファイル/ツール結果を調べ、取得可能な情報を人に聞かない。

## staff-ask-selfcheck-gate

社員・他PC・外部人へ状況を聞く前に、質問の主題に関連する Gmail・Discord・シート等を自分で照会する。求人応募は `to:saiyo@orgiast.jp newer_than:7d` を Gmail で検索し、電話・現地など人にしか分からない結果だけを聞く。

## pending-decision-ask-gate

報告に「判断待ち」と残すなら、同じ主題を【kim 確認用の全文】または「次に kim がすること」に選択肢と推奨付きで入れる。Claude が決められる可逆な事項は決めて進める。

## control-group-stop-gate

node tools/control-group-check.mjs --gate <変更したゲート名> で現在のソースに killed 証跡を作る。

## course-correction-gate

tools/course-corrections.json の該当ルールに従い訂正後の手順を実行する。

## doc-link-drive-guard

読む文書は node tools/gdoc-publish.mjs --authuser <開く人のメール> で公開してDocリンクを渡す。本文にも「<同じメール> で開いてください」を書く。

## external-state-claim-gate

対象vendorを直接照会。できない場合は未確認と書き、調査を人へ外注しない。

## feedback-form-gate

`node tools/feedback-kit/install.mjs --app <root> --upgrade` を実行してから再デプロイ（kit 未導入・版が古い・必須6機能の欠落のいずれかで deny）。方式BのリンクをHTMLへ追加、または方式Aのテンプレート/Next FeedbackWidgetを導入。台帳へアプリ名を登録。

## bihin-kcol-gate

備品管理表（全体）「備品在庫管理表」の K列は K4 の ArrayFormula の展開先。倉庫在庫数は E列へ書き、K を跨ぐ範囲は C:J と L:N に分けるか K 位置を null にする（空文字も禁止）。復旧時は K5 以降だけを clear し、K4 に `=ArrayFormula(IF(E4:E="","",E4:E-J4:J))` を戻せる。緊急時のみ BIHIN_KCOL_GATE_SKIP=1（stderr に記録）。データ破損防止のため全PCで初回から deny。

## handover-doc-gate

リポジトリ直下に HANDOVER.md を置いてから再デプロイ（ひな形: rules-extracted/project-launch-playbook.md §1.12.1。リソース一覧・env の所在・再デプロイ手順・移管チェックリスト）。全プロジェクトは別アカウントへ移管できる前提で作る決まり。緊急時のみ HANDOVER_GATE_SKIP=1。

## gh-handoff-gate

PR URL と対象ブランチ、CI/マージ状態、次の操作を書く。

## handoff-action-gate

手渡す前に、対象システム（メール/Drive/Vercel/GitHub 等）へ実際にアクセスして失敗のエラー本文を確認する。
ローカルの Grep/Glob は証拠にならない。
「元に戻せません」と人に再送・再入力を頼む場合は、第三者向けの引用文も検査対象。Sheets 書き込みなど通常の外部アクセスでは通らない。
当ターンで Drive revisions／Forms API の回答／GitHub Actions＋DWD／制作アプリのコマンドキューから復元を試し、失敗記録を本文に書く。例外は `[RESTORE-TRIED: <10文字以上の理由>]`。

## handoff-audit-gate

tools/automation-routes.json の既存経路を実行してから証拠を示す。

## handoff-branch-coverage-gate

想定される画面/権限/成功失敗の分岐と各操作を書く。

## handoff-detail-guard

ツールの開き方・入力場所・正確なボタン名・成功/失敗時の見え方を書く。

## handoff-info-guard

必要なURL/コマンド/入力値を省略せず同じ手渡し段落に書く。

## handoff-investigation-gate

試行済み経路、失敗理由、証拠、代替案を手渡し前に調べて書く。

WAIT-STALL は返事待ちを手渡し理由にせず、催促・別経路を試し、`恒久経路: <進めた実装/PR> → <結果>` で経路修正の結果を書く。

## handoff-quality-gate

[手渡し判定] に品質理由、試した自動化経路、未試行で却下した経路と証拠を書く。

## recurrence-procedure-gate

INDEX.md の「ルールの追加・変更」と kimari/R-180.md・kimari/R-081.md・kimari/R-117.md を開く。型を検索し、探した箇所数（0も可）、追加した検査、protocols/INCIDENT-TYPES.md への追記か既存型の count 加算、数え直す時期と対象、正本のコミット（16進7文字以上）か R-180 の既読印を書く。回帰テスト一覧にも項目を足す。ゲートを追加できない場合は「未追加（理由: 検査対象の形式が未確定／次: 形式確定後に検査を追加）」のように両方を具体化する。手渡しをやり直した場合は冒頭の3行も残す。

```text
[再発防止]
原因: 操作の可否を確かめず手渡した
対策: 対象ごとに最小操作で確認した
機械化: 手渡し判定に確認記録の検査を追加した
型: 手渡し前の確認漏れ型
横展開: 2箇所を検索
ゲート: 手渡し前の確認記録テスト
カタログ: protocols/INCIDENT-TYPES.md に追記
効きの確認: 来週、台帳で確認漏れの件数を数え直す
正本: R-180 既読
```

## handoff-regret-gate

`[再発防止]` に 原因:/対策:/機械化: と上の `recurrence-procedure-gate` の6行をまとめる。

## internal-recipient-gmail-guard

社内宛は `node ~/orgiast-claude-rules/tools/discord-dm.mjs "<名前 or メール>" --body "<本文>"` で Discord DM を送る（送れない時だけチャットに宛先/用件/本文を提示）。GitHubコメントの内部ハンドルは@を除く。
既存メールの社内宛転送は `node tools/gmail-draft.mjs --forward <messageId> --to <宛先>` で下書きを作成できる。

## kaizen-parallel-gate

本題を止めないでください。最初に【本題】の行で実行の証拠・承認カード・人の段の手順・「本題なし（理由）」を書き、再発防止は【再発防止】委譲: <指示ID> の1行にする。

- 【本題】の証拠: URL・送信ID・messageId・PR #・受付番号 のいずれか
- 【本題】承認カード: 宛先・本文全文・「送ってよいですか」
- 【本題】人の段: 押す場所・手順（3手以内）・準備済み
- 【再発防止】は `node tools/kaizen-dispatch.mjs --to <PC> --title <短い英字> --facts-file <事実.md>` で order に積み、出力された指示IDを `委譲: <ID>` の形で1行だけ書く

## lane-abandonment-gate

node tools/lane-doctor.mjs --probe で代替レーンを検査して実行する。

## gmail-connector-url-gate

claude.ai の Gmail コネクタは、本文や件名の `http://` / `https://` URL を保存時に Google 転送 URL へ書き換えるため使わない。

- URL を含むメールは `node tools/gmail-draft.mjs --to … --subject … --body-file …` で Gmail API へ直接保存する。
- SA 鍵がない PC では、aujust リポジトリの GitHub Actions と DWD を使う（memory: `project-cr-pc-gmail-read-via-gha-secret`）。
- 上の経路が使えず急ぐ場合は、URL を `8sp.jp/food` のようにスキーム（https://）なしで書けば書き換えられず、受信側でリンクになる。
- 2026-10-30 から全PCで初回から deny（観察期間なし）。user-PC で社外宛返信の URL が転送 URL に書き換わった実害による。
- override は、転送 URL への書き換えが起きないことを生 MIME の読み戻しまで含めて確認でき、利用者がそのリスクを明示的に受け入れた場合だけ使う。`~/.claude/gmail-connector-url-gate-override` の1行目に短い有効期限の ISO 8601 時刻を書く。
- gmail-draft.mjs で作った下書きを送る時は send_message に draftId と同じ本文の body を渡す（body は送信内容に使われない）。draftId が指定された send_message は URL チェックを通過する。

## live-artifact-read-gate

Gmail送信前に説明対象のGoogleファイルを接続済みMCPで読む。Sheetsはタブ名/見出し/凡例。権限不足は未確認と報告。

## manual-request-evidence-gate

自動化不可の根拠宣言と、実際のURL/ファイル/エラーの証拠を書く。

## manual-request-fullsteps-gate

手作業の全工程・所要時間・理由・自動化できない根拠を書く。

## session-close-target-gate

close-session.mjs を実行するターンでは、次セッションの開き方を書く前に `node ~/.claude/nightly-repo/tools/next-session-launch.mjs --show-target` を実行し、表示された起動先（vscode=新しいタブで Enter／inline=このタブで /clear／headless=新しいタブで /session-start）の1つだけを書く。意図的に省くときは本文に [LAUNCH-TARGET-OK]。

## model-agent-guard

Agent/Task の model を sonnet/haiku に明示。実装は node tools/codex-do.mjs --prompt-file <指示> --cwd <対象>。

## negative-claim-gate

対象vendorを公式CLI/APIで直接照会する。未照会の否定断定をしない。

## next-action-gate

次にすること・自動進行・セッション終了可否を末尾に明記する。
「この後の自動進行」が空・「なし」で始まる値以外なら、node tools/auto-progress.mjs --add-check --session <id> --check "<cmd>" --deadline +24h --label "<名前>" --next-claude "<次の手>" で進捗チェックを登録する。--check は完了判定（exit 0 = 成果物ができた）なので時刻だけの条件は拒否される。「夜に着手」「リセット後に着手」など開始の予約は --start-when "<開始条件>" --next-claude "<やること>" で登録する。現在ターンのバックグラウンド Agent/Bash/PowerShell も可。subagents と CLAUDE_HEADLESS=1 はこの検査の対象外。
人に作業を残す時は、このターンで実装・設定・依頼送信・ルール追加した具体物を `恒久策:` 行に書く。初回だけなら `恒久策: 一回限り: <理由>`。
例外は `[PERMANENT-FIX-OK: <10文字以上の理由>]`。倉庫作業の依頼送信の検査は免除しない。
倉庫の物理作業は `node tools/discord-dm.mjs <倉庫担当> --body-file <本文>` で依頼し、「倉庫担当へ依頼済み」と報告して kim の次の作業から外す。
NEXT-ACTION-OPEN は PR・リンク・ファイルの状態を Claude が照会し、済みなら消し、未了なら自分で実行するか「この後の自動進行」へ移す。
SESSION-CLOSE-HANDOFF / SESSION-CLOSE-NO-EVIDENCE は、確認せずこのターンで Skill `session-close` を実行し、「このセッション: /session-close は終わっているので、このセッションを閉じてよい」で終える（2026-11-04 kim 厳命）。まだ待つ物があるなら「まだ閉じない（作業中・YYYY-MM-DD HH:MM まで待つ）」。実行して失敗した時だけ、コマンドと終了コードを本文に書き `[SESSION-CLOSE-PENDING-OK: <5文字以上の理由>]` を付ける。
人にしかできない例外は `[NEXT-ACTION-OPEN-OK: <5文字以上の理由>]` を本文に書く。

NEXT-ACTION-BACKREF は前の応答への参照を消し、確認対象を「【kim 確認用の全文】」ブロックとして3行フッター直前に全文再掲する。例外は `[NEXT-ACTION-BACKREF-OK: <5文字以上の理由>]`。
NEXT-ACTION-APPROVAL-INLINE はフッター直前40行以内に「【kim 確認用の全文】」見出しを置き、文面・選択肢・URL を毎回省略せず全文載せる。例外は `[NEXT-ACTION-APPROVAL-INLINE-OK: <5文字以上の理由>]`。
cmd-ascii-guard は .cmd/.bat への日本語など非ASCIIの書き込みで出る。デスクトップ起動ファイルは `node tools/make-desktop-launcher.mjs --name <名前> --ps-file <絶対パス.ps1>` で作り直す。手書きするなら英数字だけにし、日本語の案内は .ps1/.mjs 側で出す。例外は `[CMD-NONASCII-OK: <5文字以上の理由>]`。
NEXT-ACTION-APPROVAL-NOT-LAST は「【kim 確認用の全文】」の後ろに ①〜⑨・【見出し・手間監査・恒久策・# 見出し・[マーカー] がある時に出る。順番を【最終まとめ】①②③ → 手間監査/恒久策 → 【kim 確認用の全文】 → 3行フッターに並べ替える（kim 2026-11-04: 一番下だけ読む）。例外は `[NEXT-ACTION-APPROVAL-NOT-LAST-OK: <5文字以上の理由>]`。
通る形（実測 2026-10-27）: 本文 →「【kim 確認用の全文】」見出し＋全文 →「恒久策: 一回限り: <理由>」→ `次に kim がすること: 上の全文でよいか返事を一言`。マーカー名に「・」を入れない（MULTIPLE 判定に当たる）、行に「読んで／確認して／開いて」を書かない（OPEN 判定に当たる）、「送信する」等の実行語を書かない（PERMANENT-FIX 判定に当たる）。
SESSION-OPEN-NEEDS-IN-SESSION-CHECK は「まだ閉じない（作業中・YYYY-MM-DD HH:MM まで待つ）」なのに、このセッションを起こす仕組みが無い時に対話セッションで出る（nishi 2026-10-29・11-04 指示）。台帳（`--add-check`）は Discord へ通知するだけでセッション内には何も報告しないので代わりにならない。`CronCreate` を `cron: "17 * * * *"`（毎時・分は 0/30 を避ける）・`recurring: true`・`prompt: "残作業の状態を照会し 1〜3 行でこのセッションに報告、状態が変わった時か判断が要る時だけ PushNotification、全部終わったら CronDelete して、確認せず自分で /session-close を実行"` で仕込む。CronDelete するまで7日間有効。このターン限りでよいなら ScheduleWakeup でも通る。ヘッドレス（`CLAUDE_HEADLESS=1`）・subagents の transcript・`[NO-SESSION-CRON-OK: <5文字以上の理由>]` は対象外。

## pr-handoff-gate

gh auth status で認証を確認し、既存credential helperまたは gh auth login を使用してPRを作成。URLと状態を本文へ書く。

## pretooluse-bash-delegation

node tools/codex-do.mjs --prompt-file <指示> --cwd <対象> で大規模インライン処理を依頼。

## pretooluse-delegation-warn

node tools/codex-do.mjs --prompt-file <指示> --cwd <対象> で実装を依頼。

## bash-cd-chain-guard

ONBOARDING §1.20 に従い、絶対パス、`git -C <dir>`、`npm --prefix <dir>`、またはツールの `--cwd` を使う。

## vercel-deploy-target-guard

- 正しい作業ディレクトリへ移動して、対象アプリのディレクトリから実行する。
- `.vercel/project.json` のリンク先が誤っている場合は、`vercel link --project <名>` で正しい Vercel プロジェクトへリンクし直す。
- Git リポジトリ名と Vercel プロジェクト名が異なる正当な構成は、`config/vercel-project-bindings.json` に正しい対応を追記する。

## shared-worktree-git-guard

- `git add <自分のパス>` → `git commit -F <msg> -- <自分のパス>` で自分の変更を確定する。
- commit 後は `git show --stat --format="" HEAD` でファイル名を確認する。
- stash の代わりに `git worktree add -b <branch> <別dir> origin/main` で専用ツリーを作る。

## pretooluse-headless-background

run_in_background を外し前景実行、ScheduleWakeup を使わず timeout を指定する。

## pretooluse-lane-guard

GUI operator・承認済み送信スクリプトは回数制限の対象外（Codex に委譲できない PC 操作を送信途中で止めないため）。
ゲートが本体に要求するコマンドは `gateRequired` でツール回数に関係なく常時許可する。
締め・記録・確認（`git status` / `diff` / `log`、`node --test`、`node --check`、`session-claims.mjs`、`close-session.mjs`、`kim-inbox.mjs`、`next-session.md` の編集と `next-session-rotate.mjs` / `next-session-launch.mjs`、`drive-upload.mjs` と Drive への `rclone copyto`）は回数に数えない。連結・置換・リダイレクトで実装コマンドを混ぜたものは対象外にしない。
実装の Edit/Write は 4 回で警告、8 回で deny のまま。
ゲートとガードが衝突したら回避せず、両者の契約テストを追加・修正して直す。

node tools/lane-doctor.mjs --probe で状態更新し、node tools/codex-do.mjs --prompt-file <指示> --cwd <対象>。

## report-length-gate

依頼されていない完了報告を3行以内に短縮。必要な詳細のみ参照へ。

## reported-symptom-gate

報告された障害を否定せず未再現/未照会と書く。不可視の証拠は具体的に依頼。

## self-check-before-asking-guard

質問対象を既存のAPI/ファイル/CLIで調べ、取得済み情報を提示する。

## japanese-response-gate

同じ内容を日本語で書き直す。コード・コマンド・固有名詞・URL は英字のままでよい。user が英語での返答を明示した場合だけ本文に [EN-OK] を書く。応答言語は settings.json の `"language": "japanese"`（register-hooks が全PCへ配布）でも固定している。

## response-language-gate

説明文・報告・質問を日本語で書き直す。コード・識別子・コマンド・URL・パスは原文のままでよい。Stop hook の差し戻しで書き直すときも日本語を保つ。

## shallow-answer-gate

件名・一覧・ファイル名だけでなく、候補となるメッセージ・ファイルの中身を開いて確認（read_file_content / get_message / WebFetch 等）した上で回答する。どうしても確認不能な場合は本文に [DEPTH-OK: 理由] を書く。

## settings-quality-guard

組織指示5番に従い、effortLevel が low・未設定なら既定の medium に戻す。high は設計・横断調査のセッションのみ。model は既定監督モデルに戻す。

## stop-gate

残作業を継続。人の判断が必要なときのみ具体的選択肢と根拠を提示。

## stop-gate-runner

各子ゲートの理由に従って内容を修正し、必要な実行証拠を追加する。

## url-account-gate

Workspace の URL は authuser=開く人のメール を付け、本文の同じ行か直前に「<同じメール> で開いてください」と書く。自分宛は userEmail、他人宛は共有済みの相手メール。script.google.com/home/ 系は例外。他サービスはアカウント名を直前の行に書いて URL を単独行に置き、既定と違う場合はシークレットウィンドウも指定。名簿にないログイン画面（auth./login./accounts./manager. 等、/device・/oauth・/login 等）と、手順で「開いて」と渡す URL も対象。アカウントは開いた後の行ではなく、URL と同じ行か直前の行に書く。ランチャーで開くなら tools/open-url-as.ps1 -Account <メール> -Url <URL>。

## decision-research-gate

金さんへの判断依頼・提案には「長期：バックアップ失敗に気づける／手間：金さんの操作1回」のように両方を同じ行に書く。
`[RESEARCH-OK]` でも照合は必要。照合行だけを省く場合は `[TWO-PRINCIPLES-OK: 理由を20文字以上で記載]` を添える。

費用案の前に無料・既存経路を実測し、無料案を比較の先頭に置く。同じ応答に `[FREE-ALT-CHECKED: 調べた無料経路と結果（20文字以上）]` が必要。kim の課金指示があるときだけ `[PAID-OK: 「指示の引用」]`。RESEARCH-OKでは無料確認を免除しない。

他メンバーへの DM で再送を頼む案を推奨するだけの比較表は不可。
人に作業・再送・確認を頼む案がある場合は、Claude 自身が実行する案（自動経路）を先頭に置き、試した経路と結果を書く。

費用・プラン・契約・アカウント作成・招待など user の判断や支払いを伴う提案は、user に聞かれる前に Claude が調べる。比較表（現状維持・無料の代替を含む2案以上 × 月額・得られる枠や効果・user の手間）、出典（~/.claude/pricing-brief.md か WebSearch の一次情報 URL）、推奨案と理由を付けてから出す。比較不要な場合だけ [RESEARCH-OK] <理由>。

## url-format-guard

URLを単独行に置くかMarkdownリンクにし、直後に括弧・句読点・全角文字（（）「」、。 ) ] など）を続けない。

## user-burden-gate

手作業は自動化し、不可避なら1クリックの起動手段と確認方法を用意。
本番デプロイだけは例外なし: `npx vercel deploy --prod --yes` を Claude 側で実行し、`vercel inspect` で id/created とエイリアス先を確認する。ターミナルへのコマンド手渡しも1クリック起爆ファイルも不可（`PROD-DEPLOY-HANDOFF`）。user が自分で実行すると明示した場合だけ `[PROD-DEPLOY-HANDOFF-OK] <user の文言の引用>`。

## verify-before-done-detector

実行テストとread-backを行い [TESTED]、軽微で不要なら理由付き [NO-TEST-OK]。


## substitute-capability-gate

同能力の生存レーンで実行して結果を示す（ONBOARDING §1.18.5）。user が対象プロバイダを名指しした場合のみ、本文に `[SUBSTITUTE-OK] <user の文言の引用>` を書く。

## past-log-search-gate

- user に渡す手作業手順について、今ターンの過去ログ検索を検査する。
- 対象アプリ名で `node tools/past-session-search.mjs "<アプリ名>"` を実行する。
- memory と ~/.claude/playbooks も参照し、成功した実測手順を優先する。
- 該当なしの場合は検索語を明記し、検索しても意味が無い場合のみ `[PASTLOG-OK] <理由>` を書く。

## schedule-reality-gate

その場で作業して結果を書く。待つ場合は `待つ理由:` に続けて理由（相手の返事・定時タスク・上限の解除・営業日・承認）を書く。

## past-session-absence-gate

- 過去の会話を尋ねられて「無い」と答える前に `node tools/past-session-search.mjs <語>` を実行する。
- 回答には「検索範囲」の projects・projects-archive・_deleted-backup の走査件数を書く。
- 検索不要の正当な理由がある場合のみ `[PASTSESSION-OK] <理由>` を書く。
- 返信だけの依頼と完了報告は対象外。

## side-effect-left-gate

「上書きして消してしまいました」「元に戻せません」だけの報告も副作用の放置として差し戻す。
版履歴・フォーム回答などから自分で復元して検証し、同じ行か直後の行に対処結果を書く。

「権限が reader なので招待していません」のように、1経路の権限不足を理由にやらなかったことを報告する文も差し戻す（権限語と未実施語が同じ行にある時）。権限は経路ごとに違うので、登録済みの別経路（DWD 鍵 `~/.claude/keys/*.json`・GAS・CLI・別アカウントのコネクタ）を当ターンに試し、通ればその場で実施して読み戻す。全経路の失敗を記録した時だけ `[SIDE-EFFECT-OK] <試した経路と失敗>` を書く（2026-10-23: Calendar コネクタの accessRole=reader だけで先方招待を残したが、DWD 鍵の calendar.events では通った）。

副作用・影響・残作業はこのターンで修正→検証し、該当行または直後の行に結果を書く。影響なしの場合は実測・確認・読み戻しの根拠も同じ行または直後の行に書く。単なる tool_use や予定は完了の証拠ではない。user の承認・権限・支払いが必要な場合だけ `[SIDE-EFFECT-OK] <理由>` を付ける（空の理由は不可）。コードブロック・引用行は対象外。

既存 Stop runner から呼ぶため Stop hook 設定 の追加登録は不要。`ORGIAST_SIDE_EFFECT_LEFT_GATE=0` で無効化できる。既存 rollout に従い pilot PC は即時 block、他PCは配布日と初回受領から7日間の観察後に block。

## unattended-elevation-gate

無人セッション（CLAUDE_HEADLESS=1、ORGIAST_HEADLESS_JOB 設定、SDK CLI）での UAC 必須インストール（winget install/upgrade、msiexec /i、Start-Process -Verb RunAs、choco install、Setup/Installer .exe）をブロックする。必要なインストールは対話セッションで実行するか、`node tools/kim-inbox.mjs --ask "UAC 必須インストール: <インストール対象と理由>" --answer "インストール手順"` で依頼を積む。

## answer-canonical-gate

人の質問への回答をその場限りの文面で終えず、答えを正本（社内マニュアル・FAQ・応募者向け案内ページ・テンプレート・memory・コード）に追記し、次から相手や担当者が自分で引ける形にする。追記後は `正本化: <追記先の名前とリンク>` を1行書く。
正本に答えが無い（規定が未決）なら、決める項目を user に1回で聞き、決まり次第そこへ書く。個別事情で汎用性が無い回答だけ `[CANON-OK] <理由>` を付ける（空の理由は不可）。引用行・コードブロック内の文面やマーカーは判定対象外。

事例: 2026-10-29 山元さんの「身分証の提出目的・保管方法が分かるページはあるか」という質問に、専用ページは無いと説明して直接回答用の文面だけを渡した。回答を正本へ追記し、返信にはそのリンクを載せる。

既存 Stop runner から呼ぶため Stop hook 設定の追加登録は不要。`ORGIAST_ANSWER_CANONICAL_GATE=0` で無効化できる。pilot PC は即時 block、他PCは既存 rollout の7日間の観察期間に従う。

## deferral-wait-gate

作業や委譲の完了を待つ旨と、その完了後に行う作業を残したままターンを閉じず、当ターン内に完了まで進める。待機が不要なら、そのまま次の作業へ進めて結果まで報告する。

「返信があれば〜に進めます」（REPLY_IF）で承認不要の作業を止めない。進められる作業は当ターン内で完了まで実行して結果を報告する。社外送信・削除・課金・支払い・権限変更・契約の承認手順は変えない。【kim 確認用の全文】と対象操作がある承認依頼や、操作と承認者を明記した承認待ちに続く実行は差し戻さない。「返信は不要です」は例外にならない（宣言だけで止まる形は下の ANNOUNCE_STOP が拾う）。

「このまま進めます」「まず〜を確認します」等の宣言（ANNOUNCE_STOP）で応答を終えない。宣言した作業を当ターン内で実行し、結果（実データ）まで書いてから終える。

コードブロック・引用行は対象外。既存 Stop runner から呼ぶため Stop hook 設定の追加登録は不要。`ORGIAST_DEFERRAL_WAIT_GATE=0` で無効化できる。既存 rollout に従い pilot PC は即時 block、他PCは配布日と初回受領から7日間の観察後に block。

## urgent-blocker-wait-gate

人にしかできない操作で止まって「ログイン待ち」「画像認証」「返事待ち」等を報告しているのに urgent-blocker が未登録なら止める。`node tools/urgent-blocker.mjs --add --session <このセッションID> --title "<何が止まっているか>" --ask "<人にしてほしい1操作・所要時間>" [--link <URL>]` で登録し、待つ前に待っている経路が本当に成立するか（受け手に届くか）を検証し、代替経路（別の送り方・別アカウント・メール等）と自動再試行を並行して試した結果を書く。登録すると user が使っている別セッションの冒頭に割り込み表示される（60分に1回まで）。

コードブロック・引用行・監査引用は対象外。既存 Stop runner から呼ぶため Stop hook 設定の追加登録は不要。`ORGIAST_URGENT_BLOCKER_WAIT_GATE=0` で無効化できる。既存 rollout に従い pilot PC は即時 block、他PCは配布日と初回受領から7日間の観察後に block。

## third-party-nudge-gate

他の人・他PC・他アカウントの対応待ちで止まる報告には、最終まとめの「user がやること」に任意の後押し文を必ず入れる: 「急ぐ場合だけ、<相手>に口頭やチャットで『<その1文で分かる用件。何がどこに届いていて何を対応してほしいか>』と一言伝えてもらえると早く進みます」。user がやらなくても進む前提で、必須作業とは分けて書く。

また、外部待ち（第三者待ち・本番反映待ち等）がある場合は、末尾に『このセッション: まだ閉じない（<何を待つか>・YYYY-MM-DD HH:MM まで待つ）』の待機期限フッターを必ず記載する（期限切れは kim-inbox に通知される）。待ちの進捗確認は node tools/auto-progress.mjs --start-when "<到着を判定するコマンド>" --next-claude "<届いたらやること>"（または --add-check --check "<完了判定>"）で登録する。session 内の run_in_background の見張りや CronCreate はセッション終了で消えるため使わない。

コードブロック・引用行は対象外。既存 Stop runner から呼ぶため Stop hook 設定の追加登録は不要。`ORGIAST_THIRD_PARTY_NUDGE_GATE=0` で無効化できる。既存 rollout に従い pilot PC は即時 block、他PCは配布日と初回受領から7日間の観察後に block。

## no-response-gate

差し戻されたら、直近の入力を読み、依頼を進めるか質問に答える。同じゲートの Stop フィードバックに対する再試行では、再度の差し戻しを行わない。

## warning-without-ledger-gate

警告や先送りの文とその前後1文に、実行の証拠（PR の URL、送信ID、受付番号、messageID、読み戻し・実測の値）か実体台帳の `RL-<id>` を書く。引用、コード、事故・事実・経緯の説明、質問、解決済みの報告は対象外。Stop では軽い指摘として返し、作業の実行や承認の判定には介入しない。

例として `node tools/reality-ledger.mjs warn --title "受付確認" --owner 011 --probe-kind file-regex --probe "receipt.txt|受付番号[0-9]+" --done true --next "受付記録を照合する"` の出力を使う。同じ件名と担当席で更新できる。期限は `--deadline ISO`、金さんの指摘がきっかけなら `--prompted` を付ける。

- `tick --dry-run` で自席の実測値・差分・次の段を確認する。通常の `tick` では履歴を保存し、担当席または振替先の指示ファイルに追記する。`list --open --json` で未完了を、`summary-line` で日次の件数を読む。
- `file-regex` は gb-reports 内の相対パス、`url-contains` は URL を指定し、いずれも `|検索値` と `--done true`（不一致で完了なら `false`）を使う。認証 Cookie は HTTPS の担当席で `--auth-env 環境変数名` から読む。`command` は担当席で読み取り専用のコマンドを登録する。空白を含む引数は JSON 配列にし、完了条件は標準出力の完全一致、`contains:` または `regex:` を使う。秘密は引数や出力に含めない。
- `manual-evidence` は `close RL-<id> --evidence "実物の記録"` で閉じる。本人の操作が必要なら `warn` に `--human-step --grobo-request <id> --place <画面> --step <操作> --prepared-at <ISO> --verify-probe <確認方法>` を付ける。`ready-check RL-<id>` はグロボの停止記録、場所、1〜3手、30分以内の準備、確認方法を照合する。`push RL-<id> --dry-run` はプレビュー専用。通常の push は初回だけスマホ通知キューに積み、以後はふわへの依頼案と15分の予定案を順に出す。

## unregistered-promise-gate

「この後の自動進行」に Claude の残作業がある場合は、同じセッションでこのターン中に `node tools/auto-progress.mjs --add-check --session <id> --check "<達成判定>" --deadline +2d --label "<作業名>" --next-claude "<次の作業>"` を実行する。宣言だけ、過去ターンの登録、バックグラウンド起動だけでは通らない。登録時刻 `checkRegisteredAt` は Stop の台帳更新でも引き継ぎ、現在ターンの開始以降かを照合する。memory の5回目の注意: check を時刻判定にしない。成果物があるときだけ exit 0。例外は `[AUTOPROGRESS-CHECK-OK: <理由>]`。

本文で Claude 自身が今後行う作業を約束した場合は、そのターンで実行して結果を報告するか、末尾の「この後の自動進行」に具体的な作業を登録する。「なし」のまま約束を残さない。user の返事待ちを条件にせず、返事がなくても進む形へ直す。

コードブロック・引用ブロック・かぎ括弧内の引用、過去形・完了報告は対象外。「この後の自動進行」の装飾・最終行・「なし」表記は台帳の判定を共用する。既存 Stop runner の同一ターン2回までの差し戻し上限を利用する。Stop hook 設定の追加登録は不要。既存 rollout に従い pilot PC は即時 block、他PCは配布日と初回受領から7日間の観察後に block。

## api-billing-guard
`claude /login` で Team シートを選び直す。例外は user の `[API-BILLING-OK]`（同一セッション60分）。

## claude-impl-approval
実装は `node tools/codex-do.mjs` へ委譲する。user の `[CLAUDE-IMPL-OK]` または `[LANE-OK]` のみ同一セッション60分許可。

## recipient-domain-gate

名刺画像・元データで宛先ドメインの綴りを確認し、宛先引数または送信元データを修正してから送信する。意図的な送信でも修正前は送らない。DNS が一時的に確認できない場合は警告のみで通過する。

## pretooluse-line-broadcast-guard

LINE の全員配信が本当に必要なら、kim が同じセッションで全員配信を明示したことを確認し、assistant の応答に `[LINE-BROADCAST-OK]` と書いてから再実行する。個人宛ては broadcast/narrowcast を使わず、userId を指定する `claude-mobile/scripts/line-send.mjs` から push 送信する。友だち数を宛先の身元確認に使わない。

## mail-draft-account-gate

メールは seisaku-team@orgiast.jp の下書きに作る: `node tools/gmail-draft.mjs --to <宛先> --subject "<件名>" --body-file <本文ファイル> --json` → 読み戻し `node tools/gmail-search.mjs --user seisaku-team@orgiast.jp --query "in:drafts subject:<件名>" --json` → user が「送って」と言ったら重複・矛盾照会後 `node tools/gmail-draft.mjs --send <draftId> --json`。Claude Code に seisaku-team@orgiast.jp でログインしている席（`~/.claude.json` の oauthAccount）は Gmail MCP も共有アカウント名義なので通す。緊急退避のみ `ORGIAST_MAIL_ACCOUNT_GATE=off`。

## mail-consistency-gate

生の Gmail API 送信は使わず、`node tools/gmail-draft.mjs --send <draftId> --json` で送る。この経路はスレッド全体の合意と下書きを自動照合する。block は下書きを直して解消する。やむを得ない場合のみ `--ack-consistency "<理由>"` を付け、理由を完了報告に記載する。

## outbound-claim-evidence-gate

LINE push/reply/multicast、Gmail 下書き送信、Discord DM/API 投稿の本文に「入力いたしました」「予約しました」「送付済み」など外部操作の完了主張がある場合、送信前の読み戻し証拠がなければ止める。現在ターンの assistant テキストへ `[CLAIM-EVIDENCE: TimeRex 入力 => calendar:<eventId>]` のように書く。読み戻し元は `gmail:<messageId>`、`calendar:<eventId>`、`url:<URL>`、`shot:<path>`、`api:<request-id>` のいずれか。予約・入力は確認メールかカレンダー、送付・送信は送信済みフォルダを実際に読む。引用など完了主張ではない文だけ、10文字以上の理由を付けた `[OUTBOUND-CLAIM-OK: 返信文の引用で主張ではない]` で例外にできる。

## merge-handoff-gate

PR のマージを人に頼む文（本文の「次に kim がすること」・依頼文、Discord DM、fleet-mail）は、同じターンに PR の状態照会（`gh pr view <N> --json state,mergedAt,mergedBy` 等）と自分でのマージ試行（`gh pr merge <N> --squash --auto` か `gh pr edit <N> --add-label automerge`）の記録がある時だけ通す。MERGED なら依頼を消し、自動マージされるなら「この後の自動進行」に書く。両方試して失敗した時だけ、その出力を添えて依頼する。人の承認が本当に要る時は `[MERGE-HANDOFF-OK: <理由>]`。

2026-10-25 cr 指摘: kim に「マージして」と頼んだ PR は、開くとほぼ全て既にマージ済みだった（cr568 は 2026-10-23 から push 権限があり、cr-PC の自動セッションが 10〜15分でマージ。kimkon1011 の PR は auto-merge.yml）。既存 Stop runner から呼ぶので Stop hook の追加登録は不要。`ORGIAST_MERGE_HANDOFF_GATE=0` で無効化できる。

## message-locator-gate

メッセージ・通知を人に案内する文（「Discord に送りました」「メールが届いています」「DM を開いて」など）は、次の目印がそろっている時だけ通す。毎日1000件以上のメッセージを受け取る人が、一発で見つけられるようにするため（2026-10-26 kim 指摘: 「Discord の DM で今日19時ごろの通知を開き」では、どのアカウントの誰からの何か分からず見つけられなかった）。①アプリと開くアカウント（例: Discord の cr@ ログイン、Gmail の seisaku-team@） ②送信者（Bot 名・人の名前・メールアドレス） ③場所（DM の相手名・チャンネル名・ラベル） ④日時（日付と時:分） ⑤先頭行か件名を原文のまま＋そのメッセージへの直接リンク（Discord は `https://discord.com/channels/<guild|@me>/<channel>/<message>`、Gmail は authuser 付きのスレッド URL）。できれば中身の要点も本文に書き、開かなくても判断できるようにする。目印が本当に不要な一般論だけ `[MSG-LOCATOR-OK: <理由>]`。既存 Stop runner から呼ぶので Stop hook の追加登録は不要。

## lane-repair-first-gate

全PC・全アカウントで修復可能なレーン故障を最初に直す。`node tools/lane-doctor.mjs --probe` で診断する。Codex の probe_failed は直接 `wsl -d Ubuntu -u root -- codex exec --skip-git-repo-check "ping"` の終了コードでも切り分け、probe 経路だけの故障をレーン停止と断定しない。
修復を試し、成功を実測したら `node tools/lane-repair-log.mjs --lane <名> --tried "<試した手段と実測>" --result fixed`。`unfixable` は lane-health の reason が `billing` / `dead:oauth_consent` / `dead:physical_operation` / `quota_wait` の場合だけ受理する。原因未分類や修復可能な失敗では、分類修正と別キー・OAuth無料枠・OpenRouter 等を試す。同一故障で3回連続修復不可なら notify-kim に1回通知する。429/usage_limit で reset が判明している quota_wait は修復対象外で、SessionStart に出る代替の安いレーンへ回す。gate 自体の例外は gate-errors.jsonl に記録して fail-open。

## pdf-deliverable-visual-gate

対象PDFを `node tools/pdf-page-check.mjs --pdf <file>` で再描画し、出力された全ページPNGを現在のセッションで1枚ずつ Read する。修正した場合は描画と全ページReadを最初からやり直す。

## deliverable-drive-link-gate

成果物は Drive にアップロードし、最終メッセージに異なるファイル数以上の Drive / Docs URL を載せる。③でファイルの利用を依頼する場合は③にも必要数の URL を載せ、authuser に開く人のメールを付ける。
② と ③ で見てもらう成果物は、その箇条書きと同じ単位に Drive / Docs URL を書く（例: `- チラシ初稿 PDF https://drive.google.com/file/d/…/view`）。

- `node tools/drive-upload.mjs --file <path> --folder <folderId> --authuser <開く人のメール>`
- 鍵が無い PC: `rclone copyto <file> <remote>:<name> --drive-root-folder-id <folderId>`（drive リモート）、または Drive MCP。
- 全手段が失敗した場合は `[DRIVE-UPLOAD-FAILED: <20字以上の実際のエラー本文>]` を記載する。

SendUserFile、コードブロック内のローカルパス、チャット添付だけでは完了しない。形式ゲートの降格・一般 retry cap・close-steps より先に判定する。専用状態ファイルでセッションごとの連続 block を数え、3回後の4回目だけ警告付き pass（台帳 verdict: `deliverable-cap`）とする。合格または上限通過で連続数をリセットする。

### 承認コンテキスト（2026-11-15 GridBeyond実害追加）
承認・確認・選択を求める語（承認／よいですか／どれ／選んで／確認してください／OK／判断）と成果物語（パース・提案書・見積・スライド・メール本文・草案・PDF・画像・Doc等）が最終メッセージに出た場合、各成果物の行または直後2行以内に Drive/Docs の URL（authuser=開く人のメール付き）と「<メール> で開いてください」が無いと block する。
- 案名だけの方針選択や見積金額の据え置き・値引きの判断、Claude 側の進行予定は承認対象の成果物に含めない。②・③の通常の確認依頼には既存の引き渡し検査が適用される。
- 承認依頼のパース案梅竹松には各々のURLを書く。1本のURLを複数案のURLとして数えない。
- 成果物ごとの実物URLが見つからなければ Drive へアップし直す。
- 次の成果物・箇条書き・見出しに属するURLや例外理由は前の成果物に流用しない。提案書と見積など異なる成果物にも別URLが必要。同じファイルのURLの繰り返しは1件と数える。
- `URLなし（理由: …）` は該当項目か直後2行以内の継続行に、空でない理由を明示する。承認対象にはアップロード失敗ログだけでは代用できない。
- 引用（「」『』・Markdown引用ブロック）とコード内は承認検査の対象外。ただし既存のローカルファイル引渡し検査は維持する。
- アカウント案内はURLの同じ行または前後1行に置く。authuserと案内のメールは一致させる。共有権限そのものはこのテキスト検査で検証できないため、既存の共有・読み戻し手順を先に実行する。
- 既存ゲートと統合されており、ゲート名・GATE_CONTRACT・状態管理は共有。

## bg-turn-report-gate

バックグラウンド完了通知の後は、成功／失敗とその証拠、次の自動進行を本文に書く。同じ通知ターン内で `node tools/notify-kim.mjs --kind info "<結果・証拠・次の自動進行>"` を実行し、`delivered: "session-inbox"`・`id`・`kind: "info"` の成功応答を確認する。直前の人の入力から10分以内は inbox 保存のみ免除される。`stop_hook_active` が真なら再ブロックしない。

`setup --converge` は既存の `stop-gate-runner.mjs` を登録し、その `next-action-gate.mjs` から本ゲートを呼ぶため、独立した Stop フックは登録しない。実体は tools ディレクトリの配布に含まれる。

## mail-send-approval-gate

本文の全文をチャットに表示し、その後の kim の明示承認を得る。本文を変えたら再表示・再承認する。gmail-draft --send は現在の下書きを読み戻して照合する。多数宛は `node tools/mail-bulk-approve.mjs --input <JSON> --project-dir <新規clasp管理dir>` で1社ずつチェックする承認シートを作る。下書き作成・更新は止めない。

## delete-approval-gate

削除対象のパス/IDを全件チャットに列挙し、その後の kim の明示許可を得る。globや変数は実際の対象を展開して列挙し、具体的なパスで実行する。OS一時フォルダ・指定生成物・同ターンに新規作成成功を確認できたファイルは対象外。

無人実行（claude -p）は、依頼文（最初の人のメッセージ）に `[KIM-DELETE-APPROVED at=<ISO8601 +09:00> quote="<承認原文>" source=<ID>]` と削除対象の全件（1行1パス）がある場合だけ通る。at は現在より前24時間以内・quote 必須・対象の全件が一覧内（1件でも外れれば block。ワイルドカード・動的指定・フォルダ配下への拡張は不可）。1件1回で、`~/.claude/delete-approvals-used.jsonl` にハッシュ・対象・at・quote を記録し再実行は block。アシスタント発言・ツール結果・2通目以降の人の発言の中のブロックは無効。実装は `tools/lib/delete-delegation.mjs`。

## org-instructions-char-gate

claude.ai の「組織の指示」は3,000字上限。組織指示への追記案を含む応答には `[ORG-CHARS: n/3000]` の字数明記が必須。

- 現行全文＋追記を合わせた全文テキストを用意してから `node tools/org-instructions-chars.mjs --file <全文テキスト>` で字数を数え、結果を応答に `[ORG-CHARS: n/3000]` の形で記載する。
- 2,800字を超える場合は、追記ではなく「全文の短縮版（Ctrl+A→貼り替え）」を Google ドキュメントで渡す。その場合は応答に「全文差し替え」の文言と `[ORG-CHARS: n/3000]` を両方書く。
- 組織指示に関係ない文では発火しない。

## progress-cron-gate

自動進行・待機を約束した対話セッションでは CronCreate で定期進捗を登録する。例: cron `17 9-19/2 * * *`、prompt は「約束した対象を実測して変化だけ5行以内で報告。kim に操作は求めない」。期限付きの待ちは one-shot も登録する。同一セッションの block は1回まで。headless・非対話 entrypoint・サブエージェントは対象外。状態は `~/.claude/progress-cron-gate-state/` に保存。

## lane-claim-evidence-gate

原因: 他レーンの連鎖出力・古い監視表示だけで停止や入金を断定した。
直し方: `node tools/lane-doctor.mjs --probe`（個別は `--provider codex`）を実行し、lane-health.json の probedAt / viaChain=false / probeResult と一致する30分以内の `[LANE-PROBE: lane=codex at=<ISO時刻> direct=yes result=fail evidence=exit 1]` を本文に添える。全レーン停止には全対象の証拠が必要。実測不能は未確認と書く。Codex の単体確認は `CODEX_DO_CHEAP_FIRST=0 node tools/codex-do.mjs "Reply PONG" --kind implement --no-fallback`。稼働中の安いAIに直接渡し直し作業を続ける。引用行・コードは対象外、同一セッションのブロックは3回まで。
配布: register-hooks の共通 stop-gate-runner、setup-manifest の実体検査、onboarding-sync の tools 再帰配布、gate-rollout-manifest の全席即時 deny。settings.json の直接編集は不要。

## gemini-api-budget-gate

Gemini API の予算停止中は `node tools/llm-ask.mjs --provider openrouter ...` を代替経路として使う。`gemini-api` の `--dry-run`、`--help`、`whoami`、`version`、`models` は予算停止中も常に実行できる。予算判断が必要な場合は kim-inbox へ送る。

## tema-check-gate

本文の依頼をAIで実行できるか調べ、できる作業は済ませる。本人作業だけが残る場合は候補2案・選択理由・手順数・読む量・追加連絡・所在/期限/順番・AI代行の可否を `[TEMA-CHECK]` に記録する。`node tools/tema-check.mjs --file <下書き> --kind send --save` を実行して合格を確かめる。人にしかできない依頼には根拠付き `[HUMAN-ONLY: 理由]` を付ける。記録は本文に紐付けて保存され、送信経路がタグを除去する。本文を直したら同じコマンドで検証・保存し直す。

## progress-handoff-check

停止理由・再開確認時刻・代替経路をkim-inboxと最終メッセージへ。決定済み社内連絡は整合性チェック後に送信・読み戻し。明示的送信禁止時は本文案をREPORTに残す。別アカウントの担当PCへ委譲可能なら即時実行し、再開確認はリセットより遅らせない。

## unverified-checkable-fact-gate

未確認と書く前や第三者への確認文へ入れる前に、Drive と Gmail を検索して結果を書く。
同じ応答に `探した場所: Drive「<検索語>」n件、Gmail「<検索語>」n件` と記載する。
文書・メールに存在しない種類の情報だけ `[UNVERIFIED-OK: <8文字以上の理由>]` で除外できる。

## user-task-delegation-stop-gate

購入・手配・支払い・予約・調査は相手に頼まず、AI が自分で行って結果だけを伝える文面へ直す。
人にしかできないこと（現物の状態確認・現地作業・本人確認）だけ、`[HUMAN-ONLY: 理由]` を付けて依頼する。
用件が混ざっている場合は、調達・購入・支払いの件を本文から外し、AI 側で片付けてから結果を伝える。

## send-ledger

`send-ledger.mjs execute` が送信を止めたときの復旧手順。

止めたAIは `node tools/send-unblock.mjs start …` で手順を始め、送信まで担う（決まり R-024 の4〜8）。

- block された理由を `state.json` の該当エントリ（`blockCode`・`blockedAt`・statusReason）で確認する。
- **GATE_BLOCKED**: メール経路が DWD でないか、下書きと承認内容が一致しない。`node tools/send-ledger.mjs status` で台帳の状態を確認し、経路・下書き・承認を修正して `node tools/send-ledger.mjs execute <id>` を再実行する。
- **APPROVAL_UNVERIFIED**: 承認が最新の kim 発言と一致しない。承認チャットで最新のやり取りを確認し、必要なら再承認を得る。
- **DUP_SAME_ORG** は同じ会社の別宛先への同じ用件です。先に送った分の扱いを金さんに確認し、両方に送る場合は明示の承認を得ます。
- **HELD_FOR_CHANGE** は保留または差し替え済みです。台帳の理由を確認し、差し替え前の行からは送りません。
- **CHANGED_AFTER_APPROVAL** は承認後の取消・修正指示です。変更後の宛先と全文を提示し直し、改めて承認を得ます。
- 個別に保留するには `node tools/send-ledger.mjs hold <id> --reason "<理由>" --by <名前>` を実行します。
- ドメイン宛ての未解消行をまとめて保留するには `node tools/send-ledger.mjs hold --domain <ドメイン> --reason "<理由>" --by <名前>` を実行します。
- 保留の解除には `node tools/send-ledger.mjs release <id> --by <名前>` を使います。送信実行時に承認を再照合します。
- **SEND_ERROR / READBACK_MISSING**: Gmail API の一時エラーまたは送信実績の読み戻しが未完了。`node tools/send-ledger.mjs status` で確認後、次の watch 実行で再試行される。
- **ADDRESS_UNRESOLVED**: 送信先アドレスが未解決。`node tools/send-ledger.mjs set-address <id> --to <addr> --by <名前>` でアドレスを設定する。
- **BODY_MISMATCH**: 下書きの本文・宛先・件名が承認時と異なる。下書きを承認時の内容に修正して再実行する。
- 不明なエラーは `state.json` の errors 配列と statusReason を確認する。

## send-unblock

送信ゲートで止めたAIが、解決策の提示から送信・送信済みの確認まで一貫して担うための手順と、放置の常時検出。チケットは `~/.claude/send-unblock/tickets.json`（`SEND_UNBLOCK_HOME` で上書き可）。

- `node tools/send-unblock.mjs start --key <台帳IDか下書きID> --gate <名前> --code <CODE> --reason "<理由>"` でチケットを開き、5手順（propose→修正→confirm→approve→can-send→sent→verify）と送れる経路の棚卸しを出す。
- `propose`（解決策を書く）→ `confirm`（金さんへ全文＋詰まった理由をカードで最終確認）→ `approve`（承認を記録。override は明示の上書き表現＋確認後＋金さん本人のときだけ）→ `can-send`（送る直前に送信済みフォルダを数える）→ `sent`（各宛先1回だけ）→ `verify`（送信済みフォルダの実物を数える）→ `report`。
- 「送って」の2段階を区別する: 通常の「送って」は requiresRecheck=true（送る前にゲートを全部通し直す）。「チェックを承知で送れ」「今すぐ絶対におくれ」などの明示の上書き表現は、確認後・金さん本人のときだけ override（根拠を保存）。
- 経路の棚卸し（`route`/`routes`）: グロボの送信カード・鍵経路のGmail・ふわのDWD・他PC・止めたAI自身の再送を `unchecked` で作る。確かめていない経路を「無い」と扱わない。可の経路が見つかったら、その場で金さんへ提示し実行に移す（数時間待たせない）。
- 二重送信の防止: カード押下とチャット指示が重なっても各宛先1回だけ。`can-send --sent-count` で送信済みフォルダの実数を必須にする。
- **RECIPIENT_NOT_APPROVED**（終了値2）は承認外の宛先です。変更後の宛先を含めて承認を取り直します。
- **INTENT_ALREADY_SENT**（終了値3）は差し替え前の宛先へ送信済みです。送信済みの記録を照合し、再送の要否を金さんに確認します。
- **CLAIM_ACTIVE**（終了値3）は同じ宛先または同じ会社へ送信中です。処理結果を確認し、再試行前に送信済みを数え直します。
- `watch --once` は `send-ledger.mjs watch` からも1周ごとに呼ばれる（sweep）。未完チケットの放置・承認済み未送信・未確認経路の放置を chase として検出し、ふわ宛ての outbox 文を作る。
- `status` / `report` で状態と送信報告を確認する。

## recipient-history

`node tools/recipient-history-check.mjs --to <宛先> --body-file <本文> --json` で履歴を再確認する。検索失敗なら対象のメールボックスと読み取り権限を確認して再実行する。候補の件名・最終日・受信履歴から今回の担当者を特定し、宛先と宛名を直す。先方指定などで窓口を使う場合は `--ack-recipient "<具体的な理由を10文字以上>"` を付ける。承認時は検索結果と例外理由を添える。

## approved-send-timing-gate

承認済みの送信はその場で進める。金さん・先方の時刻指定がある場合は指定原文を `[送信時刻: 金さん指定「原文」]` または `[送信時刻: 先方指定「原文」]` として添え、`node tools/approved-send-watch.mjs scan-text --file <本文>` で再検査する。

## outbound-premise

根拠のない条件を削るか、お客様の発言を日時・発言者とともに保存し、`--premise-source <ファイル>` を出典ごとに指定して再確認する。例外は `--ack-premise "<確認した理由を10文字以上>"` に記録する。出典や例外理由は送信時にも指定する。どちらの例外も社外送信の承認を代替しない。
