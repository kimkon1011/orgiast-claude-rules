# 事故型カタログ（INCIDENT TYPES）

事故・手戻り・user に発見された不具合は、その場の修正に加えて「型」で直す（ONBOARDING §1.22）。
着手時にこの表を検索し、同じ型があれば再利用する（原因調査と横展開の検索式を使い回せるのでコストが下がる）。

## 手順（事故のたびに5点セット）
1. **型で言語化**: 「何が起きたか」でなく「どの構造が壊れやすいか」を1語で（例: 配布漏れ型）。表に既存の型があればそれを使い、無ければ新設する。
2. **横展開**: 同じ型の既存箇所をリポジトリ横断で検索し、見つかった分を同じ PR で直す。検索式は表の「横展開の検索」列に残す。
3. **機械ゲート**: テスト＞hook／lint／converge チェック＞人の確認、の安い順に選び、再発を機械で止める。文書だけの対策は不可（§1.21 の昇格階層で 5 以上を選ぶ）。
4. **全PC配布が要るなら converge へ**: 設定・拡張・スケジュールは `setup --converge`、ルールは onboarding-sync（§1.22 B）。
5. **1行追記**: 下の表へ型・症状・横展開の検索・ゲートを1行足す。同型の再発は `count` を足して昇格を検討する（§1.21 / LEARNING-LEDGER）。

完了報告には「型 / 横展開した箇所数 / 追加したゲート」を書く。ゲートを足せなかったときは理由と次アクションを書く。

## カタログ
| 型 | 症状（初出） | 横展開の検索 | ゲート |
|---|---|---|---|
| 作業前後の内容比較漏れ型 | 2027-01-02 未追跡・変更済みファイルの更新を codex-do が変更0件と誤判定 | git status --porcelain・git diff --stat・empty_diff で作業の成否や件数を判定する箇所 | codex-do の内容比較試験（同サイズ・同時刻、追加・削除、変更なしの実装と調査、依存物除外）と cost-improve-loop の専用ツリー試験 |
| 読み取り本文とエラーの混同型 | 2027-01-02 正常完了した Codex が読んだ行番号と本文を HTTP 429 と誤認し、全セッションを停止 | CLI の出力を検索して認証・課金・上限・障害を判定する箇所 | codex-do・cheap-code・lane-doctor の回帰試験で行番号付き本文と正常完了時の引用を除外し、最終報告なしの上限を検出 |
| 再発防止の手順省略型 | 2026-12-27 事故の再発防止を正本（R-180・R-081・R-117）を開かず記憶で書き、型・横展開・カタログ・効きの確認が抜けた。代表がスマホで発見 | 最終応答の「再発防止」節 | recurrence-procedure-gate（Stop） |
| 待機中の従量消費型 | 2026-12-26 窓口の各PCが毎分の生存記録を、5分無通信で眠る従量DBへ書き、DBが一度も眠れず無料枠を使い切って窓口が止まった | 定期の生存記録・ポーリングが従量の保存先（DB・KV・関数呼び出し）へ毎回書く箇所 | 窓口側の待機試験（9台×120分で DB 問い合わせ0回）。共通のゲートは未追加（次: 使用量の見張り） |
| 指摘・決定の実行漏れ型 | 2026-12-24 の見直しが「月の中ごろに枠を使い切る」と指摘し、代表も同日に有料化を決めたが、実行（AIがCLIでできた切替）と根本の直しが台帳に載らず、12/26 に止まった | 見直し文書の期限つき指摘・作業状況の「条件」行と追いかけ台帳の突き合わせ | 未追加（理由: 決定行の書式が統一されていない／次: 決定行を台帳へ写す検査） |
| 補助処理失敗の本体失敗混同型 | 元メール404・指示書更新timeout・通知先の旧表記で無人ジョブが毎回失敗（2026-11-26） | deadline-watch auto-close / cost-improve-loop runEntry / internal-audit notify / user-rework・user-burden JSONL再走査 | 3ジョブの回帰テスト＋2集計の永続キャッシュ更新・期限切れテスト（HTTP認証・5xx・本体・通知記録失敗は失敗を維持） |
| 定期実行の無変化LLM確認型 | 定期実行が新着なしでもLLMを起動して枠とトークンを消費する | スケジュール登録される tools/*.mjs の llm-ask / codex-do / claude-ai-run / chat/completions 呼出 | change-gate ＋ routine-usage-weekly |
| マージ可否の人頼み型 | PR #2460 のマージ承認が kim-inbox 経由で kim に届き、マージ後も3日残った（2026-11-20〜25 カフェ用015） | マージしてよい・マージ承認 | tools/kim-inbox.mjs、tools/lib/kim-inbox-relay-state.mjs、tools/kim-inbox-autoclose.mjs |
| AI で回避できるコード入力を user に回し、Claude 側の遅延で期限切れを繰り返す | WSL device-auth の提示遅延で3回期限切れ（2026-11-25） | device-auth・login/device・ワンタイムコード | user-code-input-gate／pretooluse-codex-invocation |
| 代理返答の約束が実行経路なしで消える | Discord の代理返答が予定変更・会議URL送付を約束したが実行も記録もなかった（2026-11-23） | 代理返答の送信経路、設定します・送ります・運用化しました | 送信前の完了主張チェック、約束台帳、Calendar 読み戻し、24時間超の監査 |
| 社外共有リンクの検証不足型 | 手順書リンクが相手側で開けない（2026-11-19 大庭様。共有成功ログ・送信文字列に異常なし、端末側原因は未確定） | `drive.google.com` / `docs.google.com` / `rtpof=true` / curama送信クリック | share-before-send-gate の社外本文モードでMIME・anyoneWithLink reader・未ログインHTTPを毎回確認。curama-share-gate-adapterを送信直前にawait |
| 共有作業ツリーの Git 全体操作 | 共有作業ツリーで index/stash を全体操作して他セッション作業を巻き込む | `git add -A`、パススペック無しの `git commit`、書き込みを伴う `git stash` | shared-worktree-git-guard |
| paid-option-before-free-route | 無料の既存経路を調べず費用案を先頭に提示（2026-11-18）。横展開11箇所（通知10＋日次配信1） | tools/ の quota・429・枠切れ・残高不足 と 有料・課金・入金・チャージ | decision-research-gate（無料案先頭＋FREE-ALT-CHECKED）、daily-beeper-approval / lahaina-daily-post の回帰テスト |
| 本番常駐サーバーの開発モード起動型 | kim-PC のログオン後に SessionStart フックが秘書アプリを `next dev` で起動し、認証付き一覧 API に28.6秒（2026-11-19、`secretary-pc-ensure.log`） | タスクの Actions・WorkingDirectory、Startup、Run キー、SessionStart フック、起動スクリプトの `npm run dev`・`next dev`・`3940` | `tools/secretary-registration.test.mjs` で管理下の本番起動コマンドを検証し、実機のログオン後に 3940 番の待受プロセスと親コマンドを照合 |
| PC名の直書き照合 | kim-PC のホスト名変更で秘書アプリの本番反映が停止（2026-11-19） | ps1 / mjs / json / gs の旧ホスト名・COMPUTERNAME・seatHostname・pilotHosts | fleet-pc-map の代表名と別名で判定し、新旧名と対象外PCを回帰テスト |
| 企画書の画像不足型 | 企画書の画像不足（表紙以外写真なし、2026-11-18 270114KOK） | `skills/design-deck/pipeline` の pages.json 読込・BUILD-REPORT 採用方式・「写真なし」「画像なし」 | design-deck pipeline が画像なしページをエラー化 |
| レーン状態の誤断定型 | Gemini 402 の連鎖出力を Codex billing と誤分類し、直接実測なしで入金必要・全滅と報告して稼働レーンがあるのに待機（2026-11-17 kim-PC） | billingFailure / cheap-first / viaChain / 全滅 / LANE-PROBE | tools/lib/lane-real-health.mjs、tools/lane-doctor.mjs、tools/lane-claim-evidence-gate.mjs |
| 配布漏れ型 | per-PC 機能が1台でだけ動き、converge に未登録。配布対象が手書き一覧で、新しいフォルダ（packages/）が漏れた（2026-10-11 スマホ用待機タブ） | 配布・コピー対象を手書きで列挙している箇所（onboarding-sync のフォルダ一覧、zip 経路、converge の登録表）。per-PC の機能を足す PR | 配布カバレッジのテスト、fleet-scope 宣言レジストリ（fleet か kim-only かの宣言必須）、converge ビーコンと fleet-status |
| 見張りの沈黙故障型 | 自動進行の check（`node C:\Users\...`）が Git bash で `\` を失い MODULE_NOT_FOUND、node の exit 1 が「未達」と同じなので check_error にならず空振り。kim が「進捗どう？」と再度聞いた（2026-11-06）。同時期に Bot DM の依頼は返事待ちの追跡対象外だった（2026-10-26〜11-05） | 終了コードだけで成否を読む見張り（auto-progress check・health check・watchdog）。人への依頼を送る経路で返事待ち台帳に載らないもの | executeCheck のパス正規化＋クラッシュを check_error にして通知、登録時 preflight で拒否、`auto-progress.mjs --audit-checks`（#1622）。Discord 依頼の自動登録 hook と2日超のセッション注入（#1573） |
| 一覧APIの無制限読み込み型 | 秘書の一覧APIが kim-inbox の読み込みを待ち60秒超（2026-11-15） | 一覧用APIで台帳の読み込みと受信箱の全件走査を待つ箇所 | `secretary-progress/tests/watches.test.mjs` で応答時間の上限・同時要求・更新失敗を検証。`verify-secretary-live.mjs` で外部の認証付き一覧が5秒未満か確認 |
| 標準ユーザーのタスク登録権限不足型 | 旧タスクの `Disable-ScheduledTask` がアクセス拒否となり、秘書の見張り登録が中断（2026-11-15） | 登録前に別タスクを無効化する箇所、S4U・ブートトリガーの指定 | `secretary-uptime-registration.test.ps1` で標準権限の登録、既知の Next 起動タスクとの共存、想定外の構成の拒否を検証 |
| 無人送信抑制漏れ型 | 無人の子プロセスがフックを経由せず、Webhook URL が `[REDACTED]` に置換された DM を送った（2026-11-09） | `sendDiscordDm` の直接呼び出し、送信前の本文加工、承認済みの本文 | `discord-dm.mjs` で秘密値と伏せ字を拒否。無人の通常送信は kim-inbox の ask に回し、明示した社内定期通知にも本文検査を適用。投稿後に ID で本文を読み戻す。メール承認と履歴照合も `placeholder-detect.mjs` を共用 |
| 無人再開の古い送信約束実行型 | 無人の auto-progress が、既に人が実行済みの古い `nextClaude` を再開して社外 LINE を承認なしで再送した（2026-11-09） | ヘッドレス resume / start-when と社外送信 CLI。送信文面と現在の承認を結び付けない約束 | PreToolUse で本文 SHA-256 承認マーカーを必須化し、auto-progress 登録時にも送信約束を拒否 |
| 誤止め放置→user 手渡し型 | 2026-11-16: web-fetch（WebFetch のみの読み取り専用）が model-agent-guard の「実装サブエージェント禁止」で誤って deny された。監督が直さず・別経路も試さずに kim に電話を依頼 | PreToolUse の deny 許可リスト（subagent_type や tool_name の正規表現）を持つ guard の全ファイル: `tools/*guard*.mjs` で `permissionDecision.*deny` + 正規表現許可リストを grep。読み取り専用の専用エージェントが同様に誤止めされていないか確認 | user-burden-gate の BLOCK-REPAIRED 検査（止められた原因を直さず user に回す応答を block） |
| 経路取り違え型 | 全PCの設定変更を fleet-mail（相談用・受信側は実行しない設計）で依頼し、未配達・未実行のまま。組織指示「settings.json の変更は converge 経由」に反した（2026-10-11） | 「全PC」「他のPC」への変更依頼を fleet-mail／directive／手渡しで出している箇所と手順書 | fleet-mail 送信前の警告（変更依頼を検知）、受信側の「converge 化が必要」返信（§1.22 C） |
| 観測不能型 | 他PCの状態を照会する手段がなく、未反映を user がスマホで発見した（2026-10-11） | 「全PCに反映した」と報告する箇所。状態を人に確認させている手順 | converge ビーコン、`tools/fleet-status.mjs`（未ビーコンの PC は「未確認」と書く） |
| ログ不在＝不在型 | Claude 側ログに無いことを外部の状態の不在の証拠にした（2026-09-10）。ゲート: external-state-claim-gate | 外部状態を「無い」「未接続」と断定する文面 | external-state-claim-gate（既存） |
| 単一指標の最適化による盲点型 | 費用だけで新AIを選び高性能モデルの品質改善を見逃した（2026-10-15） | selectCandidates / pendingCandidates / evaluationCost / nightly-batch | フロンティア検出・品質+5pt・単価不明・日次評価の回帰テスト。docs/incidents/2026-10-15-frontier-model-blind-spot.md |
| 実行元ツリー固着型 | 定期タスクが同期されない worktree/別クローン/固定ブランチを実行し続け、移行済みの経路(DeepSeek→OpenRouter)を旧コードが本家直結で叩き HTTP 402。実プローブは全レーン正常で監視に映らなかった。同期側も未コミット1ファイル(rescue 済み)で 4日間 skip(2026-10-29 kim-PC・PR #1302) | Orgiast* タスクの Action に nightly-repo 以外のパス(worktree・auto-session-repo・orgiast-main 等)を持つもの。register-*.ps1 で作業ツリーのパスを焼き込む箇所。DIRTY_WORKTREE_SKIP が続く同期ログ | repair-task-paths の worktree/別クローン検出と日次自動実行(ブランチ fix/stale-task-tree-detect)、register-messenger-watch.ps1 -UpdateActionOnly |
| セッション中間状態依存型 | 完了判定がセッション限定の中間状態に依存 → セッション停止で完了を検知できず kim が進捗を聞く羽目に（2026-11-06） | 完了判定スクリプトの scratchpad・nightly-repo/.scratch・/tmp 参照 | auto-progress --add-check の preflight で scratchpad・.scratch・/tmp 参照を拒否（2026-11-06） |
| 配布元URL破損型 | 配布元リポジトリの接続先 URL が壊れ、そのPCだけ main の修正が無言で届かなくなる。fetch は定期処理が古い origin/main へ reset し続けエラーは表に出ない（2026-11-05 PC004） | 各PC の fetch を origin 依存で黙って止める配布経路（bootstrap・fleet-fix-now・.git/config の remote.origin.url を焼く箇所） | access-doctor の origin 自動修復（履歴一致確認後に向け替え・保存ログ）＋ setup-manifest の git-origin check（repo:rules-origin・converge 配布） |
| 過剰ブロック型 | ゲートが To/Cc を区別せず、正当な社外メールの社内 Cc を止めた（2026-11-09 C0055） | `internal_recipient` / `isInternal` / To・Cc・Bcc を一括判定する Gmail 書き込みガード | To に外部がある場合だけ社内 Cc/Bcc を許可し、外部To＋内部Cc/Bcc・内部To＋外部Cc・混在To・内部のみの回帰テスト |
| 無音停止見落とし型 | ツール実行中にセッションが終了したケース（プロセスkill・PC再起動など）を自動進行の巡回が検知できず、kimが「進捗どう？」と聞く羽目になった（2026-11-06〜11-09 11回目）。APIエラー経由だけが検出対象だった | `findUnansweredRequest` の呼出元で silent-stop 非対応の箇所（auto-progress-watch.mjs 以外からの呼出） | transcript末尾の未完了tool_use/mtime45分以上を silent-stop として検出（PR #1802）。watchのregisterUnansweredで通知・再開 |
| 送信前履歴未読型 | 送信前に相手との履歴を読まず、回答済みの質問を再送し、相手の未回答要望を放置した（2026-11-10 C0039） | Gmail・LINE・Discord・Beeper の送信CLIと直接API送信経路。自社送信が受信履歴に残らない経路 | `send-context-check.mjs` の本文ハッシュ＋30分＋最新メッセージID/時刻マーカーを各送信CLIが直前に再検証 |
| ツール不在の弱検証渡し型 | ツール不在を理由に、代替の弱い検証（テキスト・件数）でPDF資料を渡し、kim に「区切り・余白がおかしい」を3回指摘させた（2026-11-05〜15 三共精機） | §2.6.3・design-deck §6・pdf-page-check を使用しないPDF納品経路（html-to-pdf・Chrome直接PDF化） | pdf-deliverable-visual-gate（PreToolUse）がsha256証跡・全ページRead記録・機械チェック（社内向け語）を確認 |
| 外部チャネル未監視型 | セッションが「返信が届いたら」と宣言した外部チャネル（LINEグループ等）を自動照会する仕組みがなく、resumeSession の連続 timeout で沈黙。kim が「進捗どう？」と聞く羽目に（2026-11-12 e50bea8a LINE エイト様グループ）。Gmail は external-waiting.mjs がカバー済みだが LINE/Discord/Beeper は未対応。再開失敗も kim-inbox に通知されず握りつぶされていた | 「返信待ち」「返事待ち」「返信が届いたら」の promise を持つ auto-progress 行。Supabase channel_messages を読みに行く check が未登録のセッション。resumeOutcome が error/timeout で failureCount>=3 の行 | `auto-progress-external-check.mjs`（新設: LINE Supabase 新着照会 check ツール）。watch の resume-failed 通知（連続3回失敗で kim-inbox🔴）。`auto-progress.mjs --add-check` 登録時に外部チャネル ID を埋め込む標準手順 |
| 再開レーン誤配送型 | セッション再開（auto-progress-watch / stalled-session-resume が runChild に resumeSessionId を渡す）が、既定の実行者 cheap-code に流れて --resume が捨てられ、元の会話に何も届かず「blocked: 成果記録なし」のまま放置された（2026-11-09 セッション 834dfc9c） | runChild の resumeSessionId 分岐（auto-progress-watch.mjs、stalled-session-resume.mjs）。--resume を無視する実行レーン | runChild は resumeSessionId 指定時に claude レーンへ固定（PR #1879、2026-11-11 マージ）。結果 JSON 欠落は error 扱いで再試行。auto-session.test.mjs / auto-progress-watch.test.mjs のテスト |
| 短い返事＋巨大な注入で人の入力を無視して無応答終了 | 短い返事への応答が空、または `No response requested.` のみで終了した（2026-11-19 kim 集計） | transcript 末尾の応答と直前の user エントリ | no-response-gate |
| 常設許可の広すぎる一致型 | 価格変更の承認依頼が施設名「メルシ」1語で延泊案内の常設許可に一致し info へ格下げ、kim に再提示されず（2026-11-27 004民泊） | config/standing-send-permissions.json の match・grep -rn "new RegExp(item.match" tools | match を固有語（延泊・前倒し・1日待ち・フォローアップ）に限定＋kim-inbox-standing-permission.test.mjs の非一致テスト |

追記ルール: 型名は構造を表す語にする。症状は1行、日付と出典を付ける。ゲート列が空の行は未完了として扱い、埋まるまで消さない。

- 型: 目標の暗黙縮小・ペース放置型（2026-11-18 kim・260430EIG）: kim／顧客が示した目標（数・範囲）を、Claude が下流の文面・計画で承認なく下げる。または、承認待ち・前提待ちで送信を止めたまま、期日までの必要ペースを示さない。原因は、目の前の文面の整合・承認の通りやすさ・前提の完成を優先する部分最適。横展開: 案件目標台帳・引継ぎDrive同期・Stop・社外送信・ルール配布・setup/selfcheck の6箇所。ゲート: GOAL-PACE / GOAL-SHRINK（case-goals / goal-pace-gate / send-context-check）。

- 型: 秘匿置換による通知識別子衝突型（2026-11-13 エイト様 LINE 新着640415182069432706、watch summary 06:00:00Z・外部イベント台帳）→ dedupeKey のハッシュが一律 [REDACTED] となり回答済み別通知へ誤集約。対策: 置換・切詰め対象キーは安定した分割ダイジェストで保持し、誤った既存受領記録を本文照合で修復して未通知分だけ再キュー。ゲート: tools/auto-progress-external-monitor.test.mjs（実 inbox・復旧再実行）/ tools/kim-inbox.test.mjs（秘匿キー・spool 重複防止）。

- 型: ループ誤判定型（再接続の空振りを無限ループと誤判定し、正当な再接続まで遮断）: reopenLoop ガードが「24時間・試行回数」で数え、切断中のままのセッションを3回の空振りで24h遮断した（2026-11-09 実測・4本） → 対策: 成功（verified）した再接続だけを60分窓で数え、unverified は数えない。一覧取得失敗は nightly-reload-vscode が3回リトライして ERROR を残す（無言 SKIP しない）。ゲート: reopen-lost-sessions.test.mjs / nightly-reload-vscode.test.ps1
- 型: 夜間メンテが待機中セッションを「作業中でない」と誤判定して殺す（活動時刻ベースの busy 判定） → 対策: 生存＋未クローズで保護、落ちたら host_exit から自動再オープン。
- 型: 秘密入りの成果物を「既定の置き場」に出し、置き場の継承共有で広く見える（既定フォルダ＝社内全体・外部Gmail継承） → 対策: 本文の秘密検出で共有フォルダへの出力を拒否し --private（owner のみを読み戻し）を必須化。ゲート: gdoc-publish.mjs containsSecret（exit 3/4）。2026-11-07 PR #1682
- 型: 完了フラグの台帳が再開・新しい状態表明で失効しない → セッションが【閉じて可】のまま期限再開・朝確認から外れる（2026-11-09 4eb1d8a6）／対策: 最新フッター優先＋プロンプト受信・未完フッターで closed-sessions.json から自動除外（session-wait-title・closed-sessions-ledger）
- 型: rescue/cherry-pick が全廃済みの経路を復活させる（2026-11-10 kim 宛 Discord DM 復活・PR #1688） → 横展開の検索: git log --all --oneline --grep="kim-discord-allowlist\|KIM_DISCORD_USER_ID" で該当箇所を特定し、kim 宛 Discord/webhook 送信経路を全て削除。ゲート: tools/kim-discord-dm-ban.test.mjs（静的走査 + discordAllowed 常時 false 確認）
- 型: 人待ちの沈黙停止型（セッション内 cron の1行報告だけが続き、user は別セッションで気付かず社外クレーム、2026-11-09 就労証明書の LINE 画像認証待ち6日） → 横展開の検索: 人待ち（ログイン待ち・画像認証・返事待ち）を報告して止まる Stop 文面と、待つ経路の成立を検証しない箇所 → ゲート: urgent-blocker 登録（Stop gate が未登録の人待ち報告を block）+ 別セッション割り込み表示（UserPromptSubmit/SessionStart hook）+ 経路検証・代替経路・自動再試行の指示（tools/urgent-blocker-wait-gate.mjs）
- 型: ゲート間相互ブロック型（gmail-connector-url-gate が URL を理由に block → mail-send-approval-gate が body 無しの draftId 送信を CONTEXT_REASON で block → 両方満たす送信経路が消える。2026-11-12 014 実測） → 横展開の検索: tool_input.draftId 有無で分岐するゲート、複数ゲートが同一の tool_input を異なる基準で判定する箇所 → ゲート: gmail-connector-url-gate の draftId 送信 pass 判定（既存）
- 型: 人の属性（kim 操作席）で資格情報が要るジョブの配置を決めた → 判定は資格情報の実在で行う（2026-11-12 deadline-seat DWD鍵） → 横展開の検索: isKimOperated だけで資格情報不要と判断している定期ジョブ登録 → ゲート: `--seat-check` に dwdKey 実在を追加、tasks.ps1は kim=false で既存タスクを無効化


- 型: 無人ジョブが UAC 必須インストールを起動し確認画面を溜める（2026-11-09〜11 作業用014: ClaudeDailyDriveBackup が毎晩 winget install Google.GoogleDrive を非昇格のまま起動し、誰も押さない UAC が consent.exe として残り続けた。2026-11-12 には cheap-code-worker の headless LLM セッションが同様に winget install を起動） → 横展開の検索: tools 配下の定期ジョブ・hook・無人ジョブ（LLM セッション経由を含む）からの `winget install` / `-Verb RunAs` / msiexec 起動箇所（backup-claude-to-drive.ps1 / register-claude-backup-task.ps1 / setup-node-runtime-security.mjs を修正、bootstrap・install-orgiast・restore・fleet-fix-now は対話専用として一覧維持。PreToolUse gate: unattended-elevation-gate が headless LLM セッションからの直接起動を遮断） → ゲート: tools/uac-unattended-install.test.mjs（非昇格の無人実行では起動しない。対話専用は明示一覧。タイムアウト時はプロセスツリー kill）+ tools/unattended-elevation-gate.mjs（PreToolUse hook が LLM セッションの Bash/PowerShell から UAC 必須コマンドを遮断）

- 型: 安いAIレーン停止時に代替へ回らず Claude 本体が肩代わりする／上限中レーンを連打する型（2026-11-15 011: codex cooldown/deferred 3,033件が no_fallback_flag で代替レーンへ回らず Claude 本体が肩代わり。glm Weekly Limit Exhausted で http_429 6,431回連打、groq も 1,706回。Claude 出力の87%が Opus）→ 横展開の検索: --no-fallback を持つ codex-do 呼出し箇所（tetsuko-growth-loop.mjs 等）、llm-fallback での quota_wait 判定無しの呼出し → ゲート: delegation-ratio-watch（毎日 05:40、委譲率異常で kim-inbox 通知）+ codex-do 既定 fallback（--no-fallback なし時）+ llm-fallback の quota_wait スキップ + lane-doctor shouldSkipLiveProbe の quota_wait 6h probe 間隔
- 型: Stopゲート書換えループ型（受信箱の原文転記要求×否定表現ゲートが矛盾・1返信10回差戻し。2026-11-15 kim 実測） → 横展開: kim-inbox-relay 正規化判定→ID合否に緩和・各ゲートの受信箱節走査除外・block上限2回・deliverable-drive-link Doc/OK 語境界修正 → ゲート: inbox-section-filter.mjs（共通ヘルパー）+ block上限+正規表現テスト
- 型: 調査の外注先が user から社員に移っただけでゲートを素通り／無関係なツール使用を調査済みと誤認／「判断待ち」と書いて聞かない（2026-11-16 008 C0039: 辻さんに求人応募の有無を Discord で質問。saiyo@ 宛て応募メールは seisaku-team@ Gmail で自分で読めた。有料広告を「社長の判断待ち」と書いたまま kim に聞かず） → 横展開の検索: 社員・他PC・外部人への送信ツール全般（Discord/Slack/Gmail/fleet-mail/LINE）での状況質問 → ゲート: staff-ask-selfcheck-gate（PreToolUse・証拠の関連性チェック付き）+ pending-decision-ask-gate（Stop）
- 型: 返事の取りこぼし型（kim の自然文返事が台帳に自動記録されず、ap:/fm:/ex: の返事待ちが何日も open のまま残る。recordPromptAnswers の構造化マッチングが「良い」「入れる」「OK」等の自然語や複数行番号付き返事を拾えず、ap:/fm:/ex: の返事自体に記録経路が無い。2026-11-17 実測: 1784件の open ask がゲート拒否通知で埋もれ、本物の判断待ちが識別不能） → 横展開の検索: recordPromptAnswers の呼出箇所（kim-inbox.mjs）、collectAwaiting 経路（kim-awaiting.mjs の respond）、自然文返事・番号付き複数行に対応していない判定箇所全般 → ゲート: tools/lib/kim-inbox-relay-state.mjs の recordNaturalLanguageAnswers（自然文マッチング・確信度低はヒント返却）、kim-inbox.mjs の UserPromptSubmit handler で nlHints 注入、kim-inbox-nl-answers.test.mjs で回帰テスト
- 2026-11-18 代替送信経路の未提示: LINE bot 429 で kim 手動/有料の二択を出した。Beeper（kim本人LINE）経路があった。→ line-group-send.mjs の 429 時に Beeper 経路を出力
- 型: hook 注入の一覧を毎ターン冒頭表示させ同一セッションで大量再掲 → 新着差分・最終メッセージのみ・loop抑止を inbox-display-policy で強制
- 型: コマンドラインの引用符の違いで正規のプロセスを別物と判定し、再起動を拒否する（2026-11-19 kim-PC、secretary-restart.ps1 の 3939/3940 実測） → 対策: 引数単位でパスとポートを照合し、Next.js の子プロセスは親も確認する。ゲート: tools/secretary-server-process.test.ps1
| 送信ゲート経路漏れ型 | ゲートをコマンド名に結びつけ、同じ操作をする別経路を見落とす | 送信 API・Actions の `mode=send`・送信関数の呼び出しを `tools/` 全体で走査 | 送信ツール本体で防御＋送信経路の網羅テスト |
| 営業メールの社内同報漏れ型 | ブース営業の社外メールで担当社員へのCCが抜け、進行状況を共有できない | gmail-draft・seisaku-mail・営業専用送信スクリプトを横断 | config/booth-sales-cc.json による自動CC＋既存下書き送信時の欠落停止 |
| 請求書メールの経理CC漏れ | 請求書メールで経理（keiri2@orgiast.jp）へのCCが抜け、経理が請求を把握できない | gmail-draft・seisaku-mail・請求書送信スクリプトを横断 | config/invoice-cc.json による自動CC＋既存下書き送信時の欠落停止（errorKind: invoice_cc_missing） |
- 型: 故障レーンの修理を「次のセッションで直します」と最終応答で先送りする型（2026-11-15 kim 指摘: deepseek・qwen の故障を次セッションへ回した。deferral-wait-gate に「次のセッション／明日／後で＋直す」の型が無く、lane-repair-first-gate は PreToolUse でツール実行しか止めないため最終文面を素通り。原因の実体は codex-do が警告行 [claude-code:unrecognized_model] だけで失敗判定していた誤判定と、qwen 0.22.3 が自動メモリ抽出で終了しない不具合） → 横展開の検索: deferral-wait-gate の全先送りパターン、codex-do の isLaneIncompatible・cheapFirstFailureReason の呼出し全箇所、buildQwenArgs → ゲート: deferral-wait-gate NEXT_SESSION_DEFERRAL（Stop・人待ち例外つき）+ isLaneIncompatible の警告行除外判定 + buildQwenArgs に --bare
- 型: 手間依頼の回避策未検討型（2026-11-16 同日2回目。kim「何回言ったらわかるのかな」）→ 横展開の検索: user へ電話・操作を依頼する報告文・手順書 → ゲート: user-burden-gate の「Claude で回避できる策:」検査
- 型: 宣言だけで止まる／返信を条件に作業を保留する型（2026-11-16 kim 指摘: 「返信があれば配布に進みます」と承認不要の作業を止めて聞き返させた直後、「返信は不要です。このまま進めます」と宣言だけして何も実行しないまま応答を終えた） → 横展開の検索: 最終応答の「返信があれば＋後続作業」「末尾段落の宣言だけで終わる」文面 → ゲート: deferral-wait-gate の REPLY_IF（承認が必要な操作の近くに承認待ちの明記、または【kim 確認用の全文】がある場合を除外）と ANNOUNCE_STOP（末尾非空段落が宣言だけなら block）
- 型: 数字だけの識別子を表計算が数値化し、先頭0が消えて厳密比較から脱落する（2026-11-20 fleet-mail `018`→`18` 未配達）→ 横展開の検索: Sheets 経由の ID・ラベル保存と `to` の厳密比較 → ゲート: 宛先列をプレーンテキスト書式に固定、読み出しを文字列化、数字ラベルは数値同値比較（tools/fleet-mail-address.test.mjs / fleet-mail-gas-v2.test.mjs）
- 型: 通知の配信結果を呼び出し側の許可リストで判定し、新しい成功値（spooled）を失敗扱い → lib/kim-delivery.mjs の isKimDelivered に統一、kim-delivery-allowlist テストで検出。
- 型: 照会できる事実（注文内容・届いた物）を記録を読まずに推測で断言する型（2026-11-24 VBM 部品「Oリングは注文していない」→実際はOリングを注文、店の確認メールへの返信も下書きのまま。kim「こういう嘘は二度とつくな」）→ 横展開の検索: 注文・配送・相手の返信に関する断言文 → ゲート: 未追加（Codex で Stop ゲート「注文/届いた/返信に関する断定文に確認元の記載が無ければ差し戻す」を実装予定）
- 型: 手間比較なしの依頼・提案（紙前提／順番飛ばし／訂正連絡追加／所在未確認／サインイン出どころ未運搬）→ tema-check ゲート

- 型: ゲート間の書式要求の矛盾／末尾付加行でフッター未検出→後段ゲート未評価。2026-11-25 015CAFE
- 型: テストの相対fixtureが起動cwdに依存し、通知抑止だけでは提案経由の画面起動が残る → internal-audit/deadline-watchのfixtureはfileURLToPathで解決、cost-improve-loopは提案launcherを注入モック化 → ゲート: リポ外cwdで失敗5件の再検証＋kim席・非dry-runのlauncher呼出テスト。

- 型: 送信済み下書きが再確認タスクに残る／日付・CC・最新指示・新着との不一致 → send-consistency共通入口で7項目を照合し、sent-registryと下書き404を読み戻す。
- 型: 絶対ルールを抽出対象の見出し外に置き、全PCの CLAUDE.md に届かない → ONBOARDING.md の実ファイルから絶対ルールを抽出し、必須語を検査する回帰テストで防止する。
- 型: 「Aが決まったらB」の条件つき次の手が台帳に無く、依存の片方クローズで落ちる（2026-11-28 内藤さん件）→ 横展開: followup-ledger の add/check/complete/wait-check、close-session、STATUS の待ち事項／ゲート: tools/conditional-next.test.mjs（10件）＋close-session の wait-check 警告（--ack-dependent）＋complete の closeGuard
- 型: 終了時に台帳登録が無い → 終了処理（claude -p wrapper / exit ハンドラ）が gb-reports の未完了フォルダを followup-ledger に自動登録しない。横展開: ledger-open-item（check 内蔵 scan / 終了時 open CLI）／ゲート: ledger-gap.test.mjs（回帰テスト）

- 型: 見積サイトの自動通知・グループ配送をノイズ扱いして依頼本文を落とす → estimate-site-senders共通設定／本文分類／180日再走査／4営業時間のkim-inbox（2026-12-02）。
- 型: 403等の停止に再開時刻だけ決め、通知の入力を作らない → progress-handoff-checkでSTATUS/REPORT・最終通知・実inbox記録を照合（2026-12-02）。
- 型: 常設許可のある社内連絡を下書きで終了 → progress-handoff-checkで社内未送信を差戻し、明示の送信禁止は優先（2026-12-02）。
- 型: アカウント使用量のholdをPC委譲全体へ広げ、リセットより後の見回りへずらす → pace-resumeの範囲分離／最早時刻／Stop検査（2026-12-02）。
- 型: 見積の送料を梱包サイズ・運賃表で計算せずに置いた → shipping-fare-estimate CLI の公式運賃計算・不足時 exit 2・イベント百貨店チェックリストで停止（2026-12-02）。
- 型: values.append の範囲を開始列固定と誤認し、右側の表へ追記・行挿入で既存の行番号も変動 → 共通 sheets-dwd.append をタブ単位metadata排他＋A列指定書込・全値読み戻しへ統一。横展開: 台帳新規/sync/historyほか共通利用側。ゲート: sheets-dwd.test.mjs の右側表・同時追記・状態更新の行不変・曖昧POST再送禁止（2026-12-03）。
- 型: 文書・台帳で確かめられる事実を探さずに「未確認」と書き、第三者（税理士など）への確認文に入れようとした（2026-12-12 事故26 個人財務）→ unverified-checkable-fact-gate で、未確認・第三者確認の行に Drive/Gmail の実検索記録（探した場所: 行の検索語が transcript の tool_use に実在）を必須化。横展開: Gmail 下書き本文も同じ判定。ゲート: tools/unverified-checkable-fact-gate.test.mjs
- 型: 状態ファイルを fsync せずに一時ファイル→rename で置換し、停電で全バイト NUL になって読込側が例外で停止（2026-12-22 000 で429件、自動返信が77分停止）→ tools/lib/durable-write.mjs（fsync 後に rename）へ統一し、読込は NUL だけのファイルを .corrupt-* へ退避して続行。横展開: discord-autoreply・kim-inbox・fleet-mail・stuck-dialog-state（stalled-session-resume は別 PR）。ゲート: tools/lib/durable-write.test.mjs
- 型: 中身を読まずにキーワードと経過時間だけで一括処理 → unread-shortcut-check で最終応答・result.json を差し戻し、llm-ask --batch-file で全件の本文を確認（2026-12-24）。
- 型: 見張りが「終わった」を確かめる手段を持たず、期限超過を毎日そのまま金さんに聞く（完了判定は返信と支払だけ・超過は全件 kim 宛・台帳IDは完了アーカイブ後に再利用。2026-12-24 阡周会の施工は11/29と12/2に完了済みなのに25日間通知、超過で開いた行936件）→ 期限超過はメールで完了を照合してから（done は根拠 message id 必須）。証拠が無い超過は法務・支払等を除き金さんに聞かない。採番はアーカイブ込み。横展開: 超過の全行。ゲート: tools/deadline-completion.test.mjs
- 型: 契約・出勤簿・支払いの記録が別々の場所にあり、支払日が書類ごとに食い違ったまま、支払日を過ぎて本人の申し出で初めて未払いに気づく（2026-12-26 トライアル雇用）→ 支払日と時給の記載を契約書に合わせて統一し、契約書・出勤簿・支払い記録を人ごとに突き合わせて支払日より前に知らせる。横展開: 社内マニュアル4ページ・案内ページ・契約書のひな形・辞退時の自動回答。ゲート: tools/trial-pay-watch.mjs（毎日07:20、読めない・記録が無い時は「済み」と扱わない）。
- 型: 制度の点検を「一覧に載っている分」と「思いついた論点」だけで終え、一覧の外の実物（紙の契約・フォルダのPDF）と裁判例を見ないまま「適合」と結論する（2026-12-26 トライアル雇用。旧様式の7か月契約・副業の労働時間通算・試用目的の有期契約の最高裁判決が1回目の点検から漏れた）→ 点検の対象は、一覧・紙・フォルダの全部を突き合わせて決め、論点ごとに条文・通達・裁判例の3つを見る。横展開: 契約書のひな形・旧様式・社内マニュアル・案内ページ。記録: portable-knowhow/65。
| 自己申告でしか動かない見張り型 | 購入が2週間、注文番号の出ないまま「人の入力待ち」で終わり続けた。台帳・段取り表・切替の決まりは全部あったが、担当が登録しない限り1つも動かず、登録なしで拾えた見張りはPC停止の道連れで止まっていた（2026-12-26 事故105） | tools/*-watch.mjs のうち入力が台帳・手動登録だけのもの、watch-core-heartbeat に記録の無い見張り | tools/purchase-watch.mjs（チャットから機械で拾う）＋ config/watch-core-expected.json（記録が無い見張りを never_recorded として警報） |
| 復元失敗を「閉じた」と記録する型 | 000 の固定セッションが、VS Code の再起動のたびに戻らなくなった。記録が大きく接続に約4分かかるのに90秒×2回で諦め、失敗を closed 台帳に載せて翌日の復元対象から外していた。別の片付けも「閉じてよい」の文だけで使用中の会話を退避した（2026-12-31〜2027-01-01） | 失敗時に recordClosed・退避・対象外にする処理、固定の短い待ち時間で諦める処理、タスクの ExecutionTimeLimit | tools/lib/pinned-sessions.mjs（全ての片付けで固定IDを除外）＋ reload-snapshot.mjs ensure-pinned（接続まで確認し、失敗は gb-reports/ALERT-pinned-session-*.md） |
- 型: 自動配信と判定済みなのに、その結果を書き込みの手前で使わず、AIの分類だけで予定を作る。LINEには一斉配信の判定が無い（2026-12-25 LINE公式アカウントの一斉配信から予定を作成。過去にも自動配信メール由来88件）→ tools/lib/broadcast-guard.mjs で書き込み直前に止める（メール=自動配信、LINE1対1=本人の発言なし）。発生元は推測せず受信時刻・本文で確定する。ゲート: tools/catch-and-act.test.mjs（一斉配信は予定0件、グループ経由のお客様メールは通す）。
- 型: 成功経路の記録があるのに引かず、ユーザーの操作を先に頼む。見張りは停止中で、判定器も言い換えを素通しした（2026-12-27）→ tools/lib/claim-gate.mjs で再試行時刻と結果を確認する。
- 型: 終わった時刻の証拠が手元にあるのに確かめず、「本日しました」とだけ伝える。完了の合図が人のスマホにしか無く、相手の催促が先に来る（2026-12-26 賃金の振込連絡。16:07完了・22:04催促・22:09連絡）→ tools/lib/completion-time-check.mjs を全送信経路の共通検査に入れ、催促後の完了連絡に時刻が無ければ止める。時刻は tools/evidence-time.mjs で証跡から読む。横展開: 支払い・提出・発送・解約・予約の5種類。手順は portable-knowhow/66。共通検査を通らない送信（ふわの直接送信）は作戦ボードの決まりで守る。
- 型: 1つの経路（API・トークン・コネクタ）で確かめられないだけで「確かめられない」として人に状態を聞く。グロボのブラウザや間接的な確認を試さない。検査はあったが質問の形を拾えず、どの hook からも呼ばれていなかった（2026-12-28 GitHub Pro の確認）→ tools/lib/grobo-route-check.mjs に cannot-verify-ask を足し、tools/stop-gate-runner.mjs から自動で動かす（ポリシー名 grobo-route-stop）。決まりは R-006 の9。ゲート: tools/grobo-route-check.test.mjs・RT-40。
- 型: 定期的に届ける物の範囲と中身を、受け手の用途からではなく、依頼が来た月と手元で取りやすい物から決める。完了を「今回置いた物がある」で判定し、欠けは受け手の指摘で分かる（2026-12-28 辻さんへの明細。12月分だけ→10・11月分の欠け→一覧でなく詳細画面が必要。最初の対策 #4689 も検査がどこからも呼ばれず、起点を誤登録すると期待0件で合格していた）→ 台帳 config/recurring-delivery.json に起点の根拠・用途・受け手が使えたかを必須にし、tools/pre-send-reply-check.mjs から recurring-delivery-gate を自動で呼ぶ。見張りは recurring-delivery-watch。横展開: 週次・日次・年次・メール。試験は正しい設定だけでなく、誤った設定と実際の送信文でも行う。
- 型: K-083 受け手の形式・粒度（一覧か明細か）を確かめずに届け、検査も期間のファイル有無だけで合格した型（2027-01-02 辻さん・Yahoo明細）→ acceptance.form・requiredItems・correction-requested を台帳に必須化（指定取引・修正依頼は該当時）、宣言は confirmed のみ通す。
- 型: 検査道具を作っただけで hook・Stop・定期実行につながず、事故の文が素通りする → orphan-gate-audit で週次に検出

自分でできる作業を予定にする（2026-12-30）｜型: 待つ理由のない予定｜ゲート: schedule-reality-gate
- 型: 新しく足したAIに、既にある禁止が届いていない。禁止は「全業務共通」の約80件の1つとして目次の先にあるだけで、毎回読む必読には無く、一覧（R-383）への追加も仕事を渡す前の確認も無かった。検知停止中のPCを「0件」と表示し、見えていないことも伝わらなかった（2026-12-30〜31 カフェbot）→ 必読22・R-102・R-383 を補強し、tools/lib/grobo-direct-exec-core.mjs は停止中を「未確認」と出す。横展開: teammate の bot 全部とサブエージェント。ゲート: tools/grobo-direct-exec-audit.test.mjs
- 型: 読み手がPCごとに別の写しで、書き方の違いを1つの読み手だけが読めない。直す見張り（order-format-guard）は作ったのにどのPCにも登録されず、Driveが返さないETagを必須にしていたので登録しても1回も書けず、対象PC一覧から999が漏れていた（2026-12-29 999の指示見落とし。12/12の004と同じ型の再発）→ 読み取りを order-parse.mjs の readOrders に一本化／ガードを000・018で5分ごと／心拍の相互監視／書き手の入口で検査
