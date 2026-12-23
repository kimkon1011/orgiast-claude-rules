---
name: feedback-progress-must-be-pushed-durably
description: kim が「進捗どう？」と聞く時点で失敗。複数日にまたがる自動処理は、セッション外で動く仕組み（Windowsタスク等）から成功も含めた定期報告を Discord DM で送る。セッション内の Monitor/CronCreate は進捗報告の手段にならない
metadata:
  node_type: memory
  type: feedback
  originSessionId: 90a94a2b-6335-4f5f-8feb-89bd64a53e8b
  modified: 2026-11-19T05:52:10.994Z
  count: 6
  status: PROMOTED
---

kim が「進捗どう？」と聞くこと自体が手間。聞かれる前に届く仕組みを、作業の一部として最初から入れる（2026-10-26 kim 指示「以前から依頼しているのになぜ実装されないか」）。

**Why:** LINE 自動取り込みで、①見張りを Monitor/CronCreate（セッションを閉じると消える）だけに頼り、「完了」と判断した時点で止めた ②残した Windows の毎時監視は36時間異常でしか DM しない設計で、30時間起動ゼロでも沈黙 ③成功報告がゼロ ④手動 Start-ScheduledTask で「動いた」と判定し、RunOnlyIfIdle による予定起動の失敗を見逃した。

**How to apply:**
- 翌日以降に結果が出る自動処理を作ったら、同じ作業の中で「成功も含む日次の DM 報告」と「予定どおり起動しているか（LastRunTime の鮮度）」の監視を、セッション外で動く経路（Windows タスク・nightly）に入れる。異常時のみの通知では足りない
- 「この後の自動進行」に書く内容は、セッションを閉じても動くものに限る。Monitor/CronCreate はこのセッション内の待ち合わせ専用
- Windows タスクの検証は手動起動では足りない。条件（RunOnlyIfIdle 等）は手動起動で無視されるので、予定起動の実績（LastRunTime が予定時刻に更新されたか）で確認する。アイドル条件は使わず、スクリプト側で無操作判定する
- **作業中のまま応答を終えるなら、その場で `node tools/auto-progress.mjs --add-check --session <id> --check "<達成判定>" --deadline +2d --label … --next-claude …` を登録する**。バックグラウンド実行の完了通知・「まだ閉じない」はセッションと共に消える（2026-10-29〜11-02 セッション d6f4c295 で4日放置→kim が再度「進捗どう？」）
- **防止策を入れた PR がマージされたかまで確認する**: 真因の一つは、ゲート入りの PR #1279 が CI 失敗で10/29から OPEN のまま止まり、auto-merge 有効でも永久に入らず、誰も検知しなかったこと。「実装しました」は main へのマージと nightly-repo 反映の読み戻しまで含む。止まった自前 PR は stuck-pr-sweeper（2026-11-02 依頼）で検知・修復する
- **4回目（2026-11-02 セッション 28c97712）**: 台帳には載っていたが、自動再開が2回とも期限切れで失敗した。失敗した再開自体が transcript に書き込むため「24時間以内に動きあり」と数えられ、判定 AI 不在時の判定が「様子見」に戻り続けた。停滞として報告されず5日沈黙。対策: PR #1404（上限8回失敗で stalled 報告＋X URL 案内フック）はマージ済み。ただし再開は stalled の時しか起きず1周に1日以上かかるため8回に届かない。追加修正（失敗した再開の書き込みを証拠から除外し、連続2回失敗で報告）を fix/autoprogress-failed-resume-evidence で依頼。台帳は1セッション1件なので、複数の約束は1つの check にまとめる。Codex が WSL で `chdir ... failed 5` / `Not inside a trusted directory` で即死するときは、WSL の /mnt/c が EIO で壊れている。`wsl -u root -- sh -c "umount -l /mnt/c; mount -t drvfs C: /mnt/c -o metadata"` で直る（lane-repair-first-gate の許可外なので先に lane-repair-log を記録）
- **6回目（2026-11-05〜06 セッション 1474e8f5）: check に Windows パス（`node C:\Users\...`）を書いた**。auto-progress は Git bash の `bash -c` で実行するため `\` が消えて MODULE_NOT_FOUND、node の未捕捉例外は exit 1 なので「未達」扱い→check_error にならず毎回空振り、kim が「進捗どう？」と再度聞いた。check のパスは必ず `/` 区切り（`node C:/Users/...`）。登録直後に同じ check を手で実行して exit 0/1 の理由が stdout に出ることを確かめる。恒久策は executeCheck のパス正規化＋クラッシュの error 判定（fix/auto-progress-check-silent-crash）。
- **5回目（2026-10-28〜11-02 セッション 456a69e5）: `--check` に時刻判定を書いた**。「10/29 9:45 を過ぎたら exit 0」としたため、auto-progress は exit 0 を「達成」とみなして 10/29 10:00 に done で閉じた。セッションは起こされず、各席への照会は5日間誰もしなかった。check は成果物（報告ファイル・PR の mergedAt など）があるときだけ exit 0 にする。遅い check は `~/.claude/auto-progress-checks/<名前>.mjs` にファイル化し、`--timeout 120` を付ける
- **6回目（2026-10-30〜11-02 セッション acf493cf・案件 260430EIG の引き継ぎ）: 引き継いだ案件が kim から見えなくなった**。
  - check を「引き継ぎメールが届いたか」にしたため、10/30 11:00 に done で閉じた。
  - 以後の作業（12/12 への延期など）は seisaku-team@ の3台で進み、案件ハブにはすべて記録されていた。
  - しかし朝夕のまとめ（auto-progress-digest）は kim-PC ローカルの台帳しか読まないため、kim には何も届かなかった。
  - 対策: 案件ウォッチ（case-watch.json）を追加し、案件ハブの STATE と LOG をまとめに載せる（feat/case-progress-digest、Codex に依頼）。
  - 引き継ぎ・委託の check は「受け取ったか」ではなく、案件ウォッチへの登録で代える。
- **7回目（2026-11-02〜11-04 セッション 0c1acc2f・OpenRouter オートチャージ監視）: check も通知も正しく動いたのに、kim-inbox で埋もれた**。check は 11/02 14:04Z に done を検知し、kim-inbox に info を作った。しかし open は2日で1042件（大半は「別のパソコンへ送った連絡が届いていません」の同文重複）。selectContext は古い順に info 3件しか出さないため、shownCount 0 のまま kim には届かなかった。対策（2026-11-04 マージ・nightly-repo 反映済み）: PR #1484（同文 info の集約・このセッションの進捗を最優先・`--compact`、初回で323件→140件）、PR #1491（未表示の進捗を ask より先に短く表示。ask 5件が1800字枠を使い切り121件が出なかった）、PR #1495（hook の stdin 待ち 100ms→2000ms。3回に1回、何も出さずに終わっていた）。**「通知した」は配送ログではなく、kim-inbox の shownCount>0（＝実際に提示された）で確かめる**
- **7回目（2026-11-04 セッション 28c97712・同じ依頼で kim が2回目の「進捗どう？」）: 「週次リセット後の夜間」を時刻にせず待ち続けた**。
  - 依頼日 10/27 の直後のリセット（10/29 0:00 JST）は 11/02 の時点で過ぎていたのに、「次のリセット」を待った。
  - 待つ条件をセッション内の CronCreate だけで見張っていた。その確認は「ファイルがあるか」だけで、リセットしたかは一度も調べなかった。
  - 変化がなければ黙る設計にしていたため、kim には着手予定時刻が一度も届かなかった。
  - 2時間ごとの確認が transcript に書き込むので、見張り役からは「作業中」に見え、停滞として報告されなかった。
  - 対策:
    - 条件待ちは `auto-progress.mjs --start-when "<cmd>"` で台帳に載せる（セッションを閉じても残る）。
    - リセット時刻は `node tools/claude-plan-usage.mjs --json` の `sevenDay.resetsAt` で実時刻にする。
    - 報告には「何時に着手するか」を書く。
    - Claude の枠を使わずに済む作業（Gemini や Codex に任せる生成）は、枠のリセットを待たずにすぐ着手する。
    - 見張り役の修正（PR #1496、11/04 マージ）: 定期実行のターン（`turnOrigin:"scheduled"` または `wakeupSource` あり）を活動に数えない。`promptSource:"system"` はバックグラウンド完了通知にも付くので判定に使わない。
    - Web 検索つきの調査の代わりの経路: このPCの gemini CLI は GEMINI_API_KEY が無く exit 41 で止まる。xAI Responses API に `tools:[{type:"web_search"},{type:"x_search"}]` を渡す方法（grok-x-fetch の loadKey を流用）で、出典つきの調査ができた。
- **8回目（2026-10-20〜11-04 セッション c6a31e7c・LEDUP 横ジョイント10本の発注）: 送信失敗のまま15日沈黙**。
  - Gmail MCP の send が「Tool permission stream closed」で中断された。送信済みフォルダが空であることまでは確認したが、応答を「No response requested.」で終えた。
  - kim への報告も、台帳への登録もしていなかったため、見張り役の対象外になり、kim の「進捗どう？」で初めて発覚した。
  - さらに、送信元を kim@（MCP）にしていた。10/25 からは seisaku-team@ の `gmail-draft.mjs` が正しい経路。
  - 対策: 外部へ送る操作が失敗・中断したら、同じターンで別経路（gmail-draft.mjs）で再送するか、kim に「未送信」と明記したうえで台帳に `--add-check` してから終える。「送信済みが空」を確かめた時点で終わらせない。
- **9回目（2026-11-04〜05 セッション a95e1b80・医師向けメディアの営業リスト）: 最初の成果物で done にし、後から追加された依頼が台帳から外れた**。
  - check を「done.flag があるか」にし、1つめのリスト（学会出展企業）を書いた時点で自分で done.flag を作った。そのため台帳はそこで閉じた。
  - 同じセッションで kim から「医師向けメディアの出稿企業も」と追加の依頼が来たが、台帳に登録し直さなかった。夜間にサブエージェント2本が週の上限（429）で止まっても検知されず、kim の「進捗どう？」で発覚した。
  - 対策: done の目印は「kim が受け取ったと返答した後」にだけ作る。同じセッションで追加の依頼を受けたら、着手と同時に `--add-check` し直す（台帳は1セッション1件なので、約束を1つの check にまとめて上書きする）。サブエージェントが 429 で止まったら、同じターンで代わりの経路（Grok の web_search など）に回すか、kim への報告文に「止まった」と書く。
- **9回目（2026-10-23〜11-04 セッション 69e7767c・メディアレーダー自動提案）: 同意待ちが開いているセッションの中でも表示されなかった**。
  - 10/25 に実装は完了し、台帳は waiting_user になった。しかし kim-inbox の ask は 11/02 まで作られず、作られた後も shownCount 0 のままだった。
  - 原因: kim-awaiting は返事待ち126件を古い順に並べて先頭5件だけを出していた。このセッション自身の同意待ちは6件目以降になり、kim がこのセッションを開いても表示されなかった。
  - さらに、判定は1回手動で動かしただけで、定期実行（Windows タスク）が登録されていなかった。
  - 対策: PR #1520（マージ済み）で、今開いているセッションの返事待ちを全文で先頭に出すようにした。日次タスク OrgiastMediaRadarDaily を 10:10 に登録した。予定起動の実績を auto-progress の check（`auto-progress-checks/media-radar-daily-ran.mjs`、LastRunTime と daily-log で判定）で見張る。
  - 「自動化」を報告する前に、定期実行が登録されていることを Get-ScheduledTask で読み戻す。
- **9回目（2026-11-04〜05 セッション 790fcfc6・返信遅れ対策）: 残作業を「kim の返事待ち」と同じ行に混ぜて終えた**。
  - 原因: 応答末尾の「自動進行」に Claude 側の作業（PR #1502 の競合解消・Codex の起動）を書いた。しかし check 付きの登録をしておらず、Codex への指示書も起動していなかった。
  - 台帳の行は check なし・nextKim あり。そのため見張り役は達成も停滞も判定できず、kim-awaiting では「kim の返事待ち」として表示された。
  - さらに codex-do は nightly-repo の .git に書き込めない（`cannot open '.git/FETCH_HEAD': Read-only file system`）。git 作業は scratchpad に `gh repo clone` した複製で行わせる。
  - 対策:
    - PR #1548（11/05 マージ）: 自動進行に Claude 側の作業が残るのに、このターンで `--add-check` していなければ Stop で止める。kim-awaiting では「Claude 側で進行中」を区別して表示し、6時間更新がなければ警告する。
    - 運用: 達成判定はファイル化する（例 `~/.claude/auto-progress-checks/session-790fcfc6-reply-delay.mjs`）。あわせて CronCreate の毎時チェックを置く。
- **10回目（2026-11-04〜05 セッション e58984ea・返事待ち1〜10件目）: Stop ゲートの再試行上限で見張り登録の判定が素通りした**。
  - 「この後の自動進行」を書いたのに --add-check も CronCreate もせずに終えた。stop-gate-runner-ledger では最後の2回が `pass_after_cap`。next-action-gate は最初の1コードしか返さず、見張り登録系（AUTOPILOT-*／HUMAN-WAIT-NEEDS-CHECK）は関数の末尾にあるため、手前の NEXT-ACTION-MULTIPLE 等で止まるたびに評価されず、上限後は全部捨てられた。
  - さらに「ログイン後に深夜2時に実施」と書いたが、深夜バッチ自体を作っていなかった（kim はログイン済みで待っていた）。
  - 対策: runner が通す直前に自動進行行があり open check も cron も無ければ自動で台帳登録し、見張り系コードは他コードと同時に返して retryCap の対象外にする（Codex に fix/autopilot-check-survives-retry-cap を依頼）。**ゲートの指摘が多数並んだ書き直しでも、最初に --add-check と CronCreate を実行してから文面を直す**。
- **10回目（2026-11-04〜05 セッション e7adb535・漏洩パスワード変更代行）: バックグラウンド完了通知のターンを、テキスト0行で終えた**。Codex 完了→テスト17件合格まで確認したのに、報告文も kim-inbox への積み込みもせず終了。台帳は open・期限 +7d で停滞判定にかからず、翌朝 kim の「進捗どう？」で発覚。さらに 1Password は夜間に自動ロックされ、op が `connecting to desktop app timed out` で止まっていた（kim のロック解除が要る＝夜間に黙って止まる種類の待ち）。対策: 通知ターンを無報告で終わらせない Stop ゲートを Codex に依頼（nightly-repo/.work/codex-bg-turn-report-gate.md、fix/bg-turn-must-report）。セッション内は CronCreate 毎時で「変化なしでも kim-inbox に積む」。期限は +2d に短縮。人の操作待ち（アプリのロック解除など）は、気づいた時点で PushNotification を送る。**追加の真因（11/05 実測）**: notify-kim が `kim-inbox: 台帳が使用中です` で delivered:none のまま exit 0 を返し、進捗が黙って捨てられていた。ロック（kim-inbox/info-aggregation.lock）を 01:07 起動の fleet-mail-watchdog（PID 32088、10時間稼働）が握り続けていた。修正を Codex に依頼（.work/codex-kim-inbox-lock-drop.md、fix/kim-inbox-no-silent-drop：spool 退避・待ち10秒・watchdog の保持短縮）。notify-kim の結果は delivered を必ず読み、none なら PushNotification に切り替える。無報告ゲート PR #1553 は CI 契約テスト2件（reachable remedy contract / rollout seven day window）で失敗→Codex 修正→11/05 02:32Z マージ。PR #1558（spool・exit 1・watchdog 15分期限）は main と衝突→Codex 解消→11/05 03:33Z マージ、kim-PC の nightly-repo 反映を読み戻し済み。watchdog が11時間居座ったのは、タスクの20分制限で親 PowerShell だけが終了し、node の子プロセスが残ったため。
- **10回目（2026-11-04〜05 セッション fc1b2031・1Password 導入）: 同じセッションで `--add-check` を何度も呼び、前の約束が黙って消えた**。11/15 の支払い依頼の予約（`--start-when`）と PR マージ確認が、後のラベル違いの登録で superseded になった。さらに kim のダブルクリック待ちを `--ask-file` なしで登録したので kim-inbox に出ず、nextKim は削除済みのデスクトップファイルを指す古い文のままだった。kim-inbox `--add` は fleet-mail-watch がロックを5分以上持っていて失敗し、中身の空のロックが20時間残って1項目を永久に更新不能にしていた。対策: 期限ものは kim-inbox の `--kind deadline --key --due` に載せる。kim の番は必ず `--ask-file`。約束は1つの check にまとめる。ツール修正（ラベル違いの上書き拒否・ask で nextKim 更新・ロックの取り直し）は PR #1559（automerge）。**「依頼したのに実装されない」の直接原因**: `codex-do --origin unattended` が無人枠の日次上限で fallback（gemini/deepseek）に落ち、全部120秒タイムアウト exit 124 で何も変更されずに終わっていた（11/4 に2回、11/5 に1回）。kim が対話中なら `--origin interactive` で通常枠を使う。exit 124 は「失敗・未実装」として即座に別枠で再依頼する。さらに main のままでも Windows で auto-progress の完了通知系テストが10件以上失敗（Linux CI は通る）→ Codex 調査の結果は**テストだけの問題**（一時 HOME でも実機の Git 所有者を読み kim 席＝kim-inbox 経路に分岐）。実台帳は直近7日 done 106件で doneNotifiedAt なし0件＝通知漏れなし。テスト修正 PR #1563。
- **10回目（2026-11-04〜05 セッション 70ecd572・作業用014 の登録）: ゲートは4回差し戻したのに素通りした**。
  - stop-gate-runner-ledger.jsonl に記録が残っている。原因は2つ。
    1. next-action-gate が最初の違反しか返さず、FOOTER や MULTIPLE の陰に待機チェックの違反が隠れた
    2. 差し戻しが2回に達すると pass_after_cap で通した
  - 対策: PR #1552。待機チェック4コードを他の違反と同時に報告し、上限に達したらランナーが台帳に自動登録する（session-progress-check.mjs で判定）。登録に失敗したら block のままにする。
  - 付随の失敗: codex-do の `--cwd` に、他セッションの変更で汚れた元リポジトリを渡した。終了後の検査が無関係な372ファイルを拾い、exit 3 になった。`--cwd` には必ず作業用の worktree を渡す。
- **11回目（2026-10-27〜11-06 セッション 9873da23・seisaku-team@ 下書き整理）: ask は作られたが96番目で永久に出なかった**。
  - 台帳登録は 10/27、ask の作成は 11/04 で8日遅れ。作成後も shownCount=0。
  - 原因: kim-inbox の selectContext は ask を古い順に先頭5件だけ出す。open の ask は234件で、うち229件が未表示。先頭の ask は474回表示されていた。own() は info の `作業ID:` 書式にしか効かず、台帳由来の ask（本文は「セッション <8hex>」）は今開いているセッションでも優先されなかった。
  - 対策: Codex に fix/kim-inbox-ask-priority を依頼。own を ask と「セッション <8hex>」の書式にも広げて最優先にし、残りは未表示を先に出し、未表示3日超に警告を付ける。達成判定は `auto-progress-checks/session-9873da23-kim-inbox-ask-priority.mjs`。
  - **「ask を積んだ」は完了ではない。shownCount>0 を読み戻すまで続ける。**
  - **12回目（2026-11-08〜11-11 同セッション・古川さんへの照会）: 見張りは返信を検知したのに、kim には「未達」と届いた**。
    - `--add-check` に `--next-claude` を付けたため、黙って start-when に変換された。
    - 11/09 02:00Z に checkResult=ready となり、返信本文も checkText に取れていた。しかし再開を codex-do に回して失敗した（deferred）。
    - deferred の通知は「いまの状態: 未達」で、返信本文が入っていなかった。info で shownCount 0 のまま、再試行も期限切れの通知もなかった。kim は3日後に「進捗どう？」と聞いた。
    - 対策: fix/autoprogress-ready-deferred-delivery を Codex に依頼。ready の行の deferred 通知は「条件は達成」と本文を載せた high の ask にする。失敗したら claude --resume に振り替え、2回失敗したら needs_user で止める。期限切れには ask を出す。
    - 運用: **報告だけで済む待ち（人の返事など）には `--next-claude` を付けない**。付けると実装役（codex-do）が再開を担当し、報告できずに止まる。
    - **続報（11/16）**: 修正は PR #1994 として出したが、マージされていない。11/14 に別のセッションが main を取り込み、競合を解消した。その後 CI の `test` と `test-posix` が失敗している。失敗した3件のテストは、main に入った「自動再開は廃止（再開せず通知だけ）」の方針と、PR の「失敗したら claude --resume に切り替える」部分が衝突している（期待する通知文が「自動再開は行いません…claude --resume」に変わっていた）。残すべきなのは、条件達成の通知を本文つきの high の ask にする部分と、期限切れの ask を出す部分。再開の部分は方針と矛盾するので外す。
    - **着地（11/19）**: kim の「直して」に対して、私の応答がスマホ通知の割り込みで「No response requested」のまま終わり、依頼を出さないまま3日止まった（自動再開は廃止されているので、誰にも起こされない）。再着手後、Codex が再開部分を外し、6f25442 で push、CI 4件が合格し、11/19 05:26Z に PR #1994 をマージした。nightly-repo への反映も読み戻して確認した。**割り込み（hook の通知・バックグラウンド完了）が入ったターンでも、kim の指示に対する着手（codex-do の起動など）を同じターンで必ず出す。** Windows の `runChild` 時間予算テストは負荷で不安定（実行ごとに3〜9件失敗し、Linux の CI では合格）。
  - 続報（同日）: PR #1625 は main の #1621 と競合し、CI が1件も起動しないまま止まっていた（mergeable=UNKNOWN、run 0件）。`git merge-tree` で確かめ、Codex が競合を解消して 02:29Z にマージされた。マージ後に分かったことが2つある。①kim-PC の nightly-repo に別セッションの未コミット変更があり、同期が「dirty worktree preserved」でスキップされ、マージした修正が届いていなかった。②自分で書いた check の正規表現が実装の書き方と合わず、同期後も永久に exit 1 になるところだった。**check は書いた直後に、main 側のファイルに当てて true になることを確かめる。CI が0件のまま30分を超えた PR は競合を疑う。**
- **11回目（2026-11-05〜06 セッション ed6eb629・PC 過負荷対策の配布）: 見張りは付いたが「期限切れ＝見張り終了」で外れた**。
  - 自動登録の期限が約1.5時間に固定 → 未達 → PC 過負荷で check が 30秒 timeout → watch の再開条件（周期の残り時間等）を満たさず `overdue_reported` で台帳を閉じた（auto-progress-watch.mjs:770-798）。夜間にセッションが終了し PR 作成が止まり、翌朝 kim が「進捗どう？」。
  - さらに `auto-progress.mjs:12` は `--check`＋`--next-claude` を黙って start-when に変換する（完了の見張り・未達通知が外れる）。**当面は `--next-claude` を付けずに `--add-check` する**。
  - 対策（Codex に依頼、branch fix/autoprogress-never-drop-overdue）: 期限超過でも閉じず次周期で再試行・Claude 側の進行中は変化なしでも3時間ごとに kim-inbox へ進捗・自動登録の期限は最低 +6h rolling・check timeout は閉じる理由にしない・addCheck の黙った変換の廃止。
- **12回目（2026-11-05〜06 セッション 790fcfc6・Airワーク求人の反映待ち）: 見張りは毎時動いていたが、見ている物が古かった**。
  - 完了判定 `session-790fcfc6-reply-delay.mjs` は、公開ページではなく中間 JSON（`nightly-repo/.scratch/job-posting-23man/job-posting-23man.json`）を読んでいた。この JSON を更新するのはセッション内の CronCreate だけだった。
  - 11/5 夕方にセッションが落ちて cron も消えた。担当の辻さんは 23:06 に「更新しました」と返信し、公開ページも 23万円に変わっていた。しかし OrgiastAutoProgressWatch は古い JSON を読み続け、翌朝 kim の「進捗どう？」まで誰も気づかなかった。
  - 型: **完了判定が、セッションだけが書く中間状態に依存している**。
  - 対策: 完了判定を、公開ページを毎回 fetch する形に変えた（11/06）。さらに Codex に fix/add-check-reject-session-state を依頼した。`--add-check` の preflight で、check スクリプトが scratchpad・`.scratch/`・`/tmp/` を参照していれば拒否する（指示書は scratchpad の codex-check-source-gate.md）。
  - **check は必ず外部の一次情報（公開ページ・API・gh・タスクスケジューラ）を直接照会する。CronCreate はセッション限定なので、見張りの本体にしない。**
- **13回目（2026-11-02〜11-06 セッション 4ee33e10・東邦2階HP の使用量把握）: 「翌朝確認して報告」と書いたのに check を付けず、自動登録の行は的外れな質問を kim に向けていた**。
  - 11/02 の Stop ゲート（PR #1548/#1552 のマージ前）で台帳行は open・check なしで自動登録された。nextKim は LLM 生成の「木下さんに送った文面・台帳 URL を教えて」で、kim の返事待ちとして扱われ、見張りは何も判定できなかった。
  - 木下さんは 11/02 19:59 に Bot DM で「完了」と返信していたが、その DM を見る仕組みは無く、HP は 11/06 時点でも台帳に未報告だった。
  - 対策: 返信を確かめる check（`auto-progress-checks/session-4ee33e10-hp-usage.mjs`、fleet-mail の sent-status を毎回照会し、hub が届かないときは「未達」で取り直す）を登録した。`--add-check` が古い nextKim と promise を引き継ぐ不具合は、Codex に fix/add-check-resets-stale-nextkim として依頼した。
  - **人に依頼を送ったら、同じターンで「返信が来たら exit 0」になる check を登録する。返信の届く先（Bot DM・fleet-mail）を check が直接読めることも確かめる。**
- **13回目（2026-11-02〜11-06 セッション a644b252・R640 部品の自動入札）: 台帳の移行処理が進行中の約束を上書きした**。11/05 13:00Z、PR #1577 の `migrateLegacyAddChecks`（auto-progress-watch.mjs）が、同じセッションの 10/30 の古い done 行を scheduled で末尾に追記した。そのため 11/02 の open 行（入札4件の見張り）が superseded になり、23:21Z の修復処理が古い行を done に戻した。結果、open の約束が0件になり、kim に何も届かなかった。同時期に check も PC 過負荷で 30 秒 timeout（check_error）になっていた。型: **移行・修復が「セッションの最新行か」を確かめずに追記する**。対策は Codex に依頼した（branch fix/autoprogress-migration-keeps-live-row、指示書は scratchpad の codex-ap-migration-fix.md）。内容は、新しい行があるセッションは移行しないこと、上書きされた open 行を復元すること。もう1つ、lane-guard が「Codex は生きている」の間、監督の Bash・PowerShell・Agent をすべて止める。見張りの登録や判定の手動実行もできなくなるので、登録は Codex を起動する前に済ませる。
- **8回目（2026-11-06〜11-08 セッション 28c97712）: 答えを書く前に /session-close を始め、途中で止まった**。
  - kim の質問「Muse は Claude Code から指示を出せないの？」への調査は終わっていた。
  - しかし答えを書かずにクローズ手順（memory 書き込み）へ進み、そこでツールが拒否されてターンが終わった。
  - kim には答えが届かず、2日後に「進捗どう？」と聞かれた。
  - 対策: 質問への答えと【最終まとめ】を先に出す。/session-close はその後に回す。クローズ中にツールが拒否されても、答えはすでに届いている状態にする。
- **14回目（2026-11-06〜09 セッション a644b252・同じ R640）: 期限切れの自動再開が、セッション自身を再開しなかった**。
  - check（r640-followup）は「修正 PR のマージ」だけを見ていた。そのため 11/06 21:45 に done になり、部品が未購入のまま見張りが外れた（9回目と同じ型）。
  - タイトル【11/08/19:00まで】の期限切れ再開は 11/08 10:39Z に1回だけ動いた。しかし stalled-session-resume の execute が glm、deepseek、codex-do に「続きを」と渡すだけで、Claude セッションは再開されなかった。どれも timeout で、以後「今回の件数上限」で再試行されず、kim がまた「進捗どう？」と聞いた。
  - 同じ日に kim から「Discord DM が多すぎて見られない。報告はセッションで完結させて」と指示があった。
  - 対策: Codex に fix/overdue-resume-in-session を依頼した（worktree ~/.claude/scratch/resume-in-session）。中身は ①期限切れのとき `claude --resume <id> -p` でセッション自身を再開し、transcript が増えなければ成功扱いにしない ②件数上限で溢れた分を次回の先頭にする ③kim 宛 DM の発生源をツール別に集計して kim-inbox へ切り替える。
  - check は目的全体（部品の入札成功＋修正 PR のマージ）で r640-parts-complete.mjs に作り直した。**check は「目的が達成されたか」で作り、途中の修正で exit 0 にしない。**
- **確かめる手段が本当にあるかを先に見る**: fleet status の memory 行は旧方式の `memory/shared/` を数えていて、新しい配布先 `~/.claude/shared-memory/` を見ていなかった（PR #1407 で修正）。10/31 の全PC status は全席「共有0件」の誤表示で、誰も気づかなかった
- 関連: [[feedback-kim-operates-all-seats]] [[reference-x-post-read-via-grok]] [[project-line-openchat-ai-news]] [[feedback-proactive-continuation]] [[feedback_kim_reports_in_session_not_discord]]
- **8回目（2026-11-04〜06 セッション 3577c936・佐藤さん誤配）: check が3重に空振り**。①`node tools/fleet-mail.mjs` を相対パスで書き、checkCwd（CLAUDE.md配布）に tools が無く MODULE_NOT_FOUND→「未達」扱い（#1622 で確認エラー化）②`--sent-status` は hub を10秒で打ち切り2日間全部 timeout ③そもそも返信は元メールの resultBody に入らず別メール（mail-reply-*, replyTo）で届くので、判定条件が永遠に満たされない。返信は 11/04 01:00 に来ていた。check は「外部の実物を直接読む」形（例: Discord API で DM 一覧を読む ~/.claude/checks/*.mjs）にし、登録直後に手で走らせて stdout の要約が正しいか見る。

15. 2026-11-12: PR #1923 はマージされたが本番に反映されていなかった。本番の場所 nightly-repo が、別セッションの開発用ブランチ切り替えと、救出処理の commit 時の git ETIMEDOUT（120秒）のため、rescue ブランチで dirty のまま止まっていた。main の同期は 11/11 10:39〜11/12 06:00 の約19時間止まっていた。**「マージ済み」は完了ではない。本番の場所（スケジュールタスクの実行パス）のファイルに変更が入ったことを grep で読み戻し、dry-run を実行するまでを完了とする。** さらに、方式を切り替えたときに古い方式の失敗回数が新しい方式の判定に混ざり、11セッションが再開されないまま止まっていた。
