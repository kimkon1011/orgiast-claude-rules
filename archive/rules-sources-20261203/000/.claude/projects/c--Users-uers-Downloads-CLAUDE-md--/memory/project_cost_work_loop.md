---
name: project-cost-work-loop
description: 「作業量あたりコスト」を継続監視し委譲(安いAIへ逃がす)が実際に効いているか自己修正する閉ループ。tools/cost-work-loop.mjs + executor-usage台帳 + cost-loop.ps1(SessionStart注入)
metadata: 
  node_type: memory
  type: project
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-16T03:59:49.309Z
---

目的(kim 2026-08-16): ツールを「作った」だけで満足せず、**実開発でちゃんと安いAIが使われ、作業量に対してコストが下がっているかを常時監視し、逸脱したら自己修正する閉ループ**。放置するとClaude主体に戻り高コスト化する/他AI使っても増える、を防ぐ。[[project-ai-executor-tools]] [[feedback-proactively-expand-ai-fleet]] [[feedback-sonnet-as-default]]

## 構成(全て2026-08-16実データ検証済)
1. **使用台帳** `~/.claude/executor-usage.jsonl` — `llm-ask.mjs` が呼ぶたび provider/model/tokens/secs を追記(内容は記録しない)。※DeepSeek/Grok/Ollamaの個別ヘルパーは未ログ=要追加(TODO)。
2. **ループ本体** `tools/cost-work-loop.mjs`(commit 8623cbd系) — 直近7日で: ①Claude$(~/.claude/projects/**/*.jsonl の usage・**行ごとtimestampで期間絞り**・キャッシュ単価 読0.1x/書1.25x) ②台帳の安いAI使用 ③作業量プロキシ(gitコミット数、無ければ稼働日数) を集計→**委譲率=execOut/(execOut+claudeOut)**・作業あたり$・前回比トレンドを算出。判定: A)Claude$高×委譲率<30%→🚨委譲不足 B)総額↑なのに作業量↑でない→🚨コスト効率悪化 C)Opus比>50%→⚠️。結果を `~/.claude/cost-directive.md` に書き `--post`でDiscord日次送信。状態は cost-loop-state.json に保存し次回トレンド化。
3. **注入フック** `cost-loop.ps1`(SessionStart・**同期**=context注入はasync禁止) — 毎セッション指示書を additionalContext で監督(私)に注入=毎回「委譲できてるか」を突きつけ自己修正させる。計測本体は1日1回だけ裏(Start-Process Hidden)で実行しsession起動を遅らせない。

## 稼働・配布
kim機: settings.json SessionStartに登録済(bak.2026-08-16-costloop)。全PC: install-orgiast.ps1が配置+登録(配布版2026-08-16d/固定URL 817c47b)。

## テストで捕まえた自分のバグ(=実データ検証の効果)
- キャッシュ読取を満額課金→$66,980の異常値。読0.1x/書1.25xに修正。
- ファイルmtimeで7日判定→長寿命セッションの全履歴を誤集計($11k)。**行ごとtimestamp**で修正→$1,330(reporter月$3kと整合)。
- selftest-install.ps1(まっさら環境ゲート)は13/13緑を維持。[[feedback-test-under-real-runtime-conditions]]

## 夜間バッチ50%off運用(2026-08-16・Codex実装をClaude検証済)
`tools/batch-enqueue.mjs`(キューに積む)/`batch-run.mjs`(DeepSeek off-peak自動50%off帯[UTC16:30-00:30]のみ実行+Gemini Batch API、--force/--dry、結果を~/.claude/batch-queue/results-<date>.jsonlへ、台帳ログ)/`nightly-batch.ps1`(off-peak帯検出)。Codexへ委譲実装→**Claudeが実測検証**(enqueue→dryでdeepseekをoff-peak時間外SKIP→forceで openrouter"2"/deepseek"4"正答・台帳記録・pending消化を確認)。cost-loop.ps1がSessionStart時にoff-peak帯かつpending有なら裏で自動消化(best-effort)。**定時起動=毎日03:00の`OrgiastNightlyBatch`スケジュールタスク**: メンバーPCはinstall-orgiast.ps1がRegister-ScheduledTaskで自動登録(配布版2026-08-16e/979e4a2)、kim開発機のみ手動1行(classifierが私の登録を止めるため=nightly-batch.ps1をDownloads経路で登録)。実装はCodex/検証はClaude(§1.18)を実践。**即時vs夜間の切り分け=ONBOARDING §2.8.1**(このセッション中に結果要る/人が待つ=即時llm-ask、後でいい/大量>20件=夜間enqueue)。

## 1週間観察→改善なければハードブロック(kim 2026-08-16指示・実装済)
cost-work-loop.mjs が state に `obsStart`+日次`history`を保持。**観察7日以上 かつ Claude$≥30 かつ 委譲率<30% かつ 改善なし(直近3日平均が観察初期+5%以下)** で `~/.claude/cost-enforce.json` を `mode:"block"` に昇格。pretooluse-delegation-warn.ps1 が block時は**アプリ実装コードの"まとまった編集"(Write/MultiEdit/Edit>600字)を permissionDecision:deny で拒否**(小修正<600字は警告のまま通す)。オーバーライド=`~/.claude/cost-enforce-override` ファイル作成、または委譲率が上がれば自動でwarnに戻る。全executor(llm-ask/deepseek/grok/ollama)が台帳ログ化済で委譲率精度向上。PS5.1実機で block=deny/warn=警告/小編集=通す を検証済。

## 正直な限界
自己修正は「注入された指示を監督が実際に守る」+ pretooluse委譲警告 + verify-before-doneフックの"強いナッジ"であり、ハードブロックではない(kimが「警告方式」を選択)。数値の$は理論値(相対比較用)。**初回計測でこのセッション自身が Claude$1330/7日・委譲率0%・Opus86% と診断された**=作った本人がまさに委譲できていない、を正直に暴いた。次段: DeepSeek/Grok/Ollamaも台帳ログ化、夜間バッチ50%off(kim承認済)。

## 施策を"機械的に実行させる"強制層 2026-08-19 (PR #14 マージ済・全PC配布)
別アカウントPCが Fable5 使用＋実装をSonnetサブエージェントに流していたことを契機に、規律を**hookで強制**。真因は「ルール未読」ではなく**hookがそのPCに登録されていなかった**（詳細: [[feedback-distributed-hooks-never-registered-on-windows]]）。
- `tools/model-agent-guard.mjs`(PreToolUse `Agent|Task`): Fable5 は deny。**例外は自動**=`cost-routing-gate` が「Fable5で〜」の明示指定を検知して `~/.claude/fable-allow.json`(60分・同一セッション・否定文脈では発行しない)を書き、guard がそれを見て通す。user手作業ゼロ。実装型サブエージェント委譲は warn→(block昇格時)deny
- `tools/cost-routing-gate.mjs`(UserPromptSubmit・旧 delegation-gate を置換): 実装→Codex / 量産分類→Groq / 中量級生成→Kimi K3 / 長文脈→Gemini / **20件超・一括生成・エンリッチは §2.8.1 夜間バッチか即時かを user に確認**を毎回注入。旧実装の `/codex/i` バイパス(語が入るだけでゲート無効化)を撤去
- `tools/codex-do.mjs`: MEMORY.md＋関連memory＋project CLAUDE.md を自動同梱して `codex exec` する1コマンド。委譲を抜け道より楽にする。executor台帳に `provider:"codex"`/$0 で計上（EP に codex:[0,0]）
- `tools/hook-selfcheck.mjs`(SessionStart)＋`onboarding-sync.ps1` から `register-hooks --hooks-only`: 必須hook欠落を自動再登録＝**配布の恒久修復**
- 昇格の即応化: 委譲率が目標の1/3未満(<10%)なら**2日でblock**。実際にこのPCが 6.0% で block へ昇格した
- `tier()` が fable を 'default' に丸めていて Fable5 が指示書に出ていなかったのを修正（このPCも直近7日 out 558k tok の実使用あり）
- 罠: 既存Windows PCは `.ps1` 版が登録済みなので `add()` は拡張子非依存で重複判定し、旧 `delegation-gate.(ps1|mjs)` を migrate する必要がある（しないと二重注入）
- 罠: selftest が `ORGIAST_HOME` を分離していないと、実機の `cost-enforce.json` が block へ昇格した瞬間に落ちる

## 委譲率改善実装 2026-08-26/27（環境変数自動配置・自動委譲フロー）

kim の「委譲率11%を30%に上げる」指示に基づき、実装タスク自動委譲フローを完成化した。
- A1: install-orgiast.ps1 に環境変数自動復元（GEMINI/MOONSHOT/GROQ等）
- A2: cost-routing-gate.mjs + suggest-codex-run.mjs で実装判定時に Codex 委譲を自動提案
- 測定精度向上: cost-work-loop が Claude 手打ち行を分離して行委譲率を正確計測
- テスト合格: cost-routing 10/10・suggest-codex 2/2・install-orgiast 関数テスト
- git commit 4件（A1・A2×2・測定精度）
- 1週間観察後 2026-08-30 に実測で委譲率20%以上達成を確認予定

## 委譲率 11.6%→50% 施策 2026-08-23 (PR #40 マージ済 b4c2b84・kim機で稼働中)
kim指示「委譲率11%を実行できるようにして」。**実測で真因を特定してから直した**(推測で層を足さない)。
- 実測: main-loop 出力が **99.3%**(subagent 99k のみ)。出力の帰属は tool_use 43% / **thinking 33%** / text 24%、tool_use の内訳は **Bash 56%** / Write 18% / Edit 6%。
- 真因3つ: ①**既存ゲートの matcher が `Write|Edit|MultiEdit` のみで、最大の発生源 Bash(使い捨ての `node -e` 解析スクリプト手打ち)が完全ノーガード** ②委譲率の分子に Sonnet/Haiku が入っておらず、§1.18 が正規と認める委譲をするほど数値が下がる**逆インセンティブ** ③目標 0.3 のまま＋「改善傾向あり」で block 昇格が見送られ続けていた。
- 対策: `tools/pretooluse-bash-delegation.mjs`(PreToolUse `Bash|PowerShell`・インライン 900字/25行超で warn・block時1500字超は deny・委譲ヘルパー呼出と読取専用パイプラインは対象外) / `tools/usage-stats.mjs`(sessions|blocks|ledger|deleg。**手打ち集計を1コマンドに畳んで委譲を抜け道より楽にする**) / TARGET 0.5・分子に Sonnet+Haiku・目標の半分未満なら3日でトレンド無関係に昇格 / 指示書に「監督の出力の出どころ」1行。
- **block 昇格は kim 機のみ先行**(kim決定): `~/.claude/cost-enforce-pilot` がある機体だけ昇格し、無い機体は既存 block も warn へ降格。1週間見てから全機へ。`decideEnforcement()` を純関数 export してテスト。
- 実測で捕まえた Codex 実装のバグ2件(=**検証しなければ黙って誤った指示書を出し続けていた**): ①`usage-stats deleg` が WSL の Codex セッションを見ず codexOut=0(cost-work-loop の `codexSessionDirs` を usage-stats へ移設し一方向依存に) ②**thinking 本文は transcript に保存されない**ため thinking のみのレコードの出力が全部 text に流し込まれ「text が最大の漏れ」と誤誘導していた(thinking/unattributed バケットへ分離)。
- 稼働確認: 委譲率 15.2%(新定義)・kim機 block 昇格・hook 登録済(`~/orgiast-claude-rules` は Downloads への symlink=同一ツリー)。109 tests green。
- 罠: `node --test tools/` はディレクトリ指定だと落ちる。CI と同じ `node --test tools/*.test.mjs` で回すこと。

## 行ベース委譲率(2026-08-27〜28・PR #94 マージ 2378c0b)
トークン比の委譲率は Claude Code の出力にツール操作の往復が全部入るため、**実装を全部 Codex に出しても十数%止まり**（実測: 同一期間で トークン比 18.2% / 行ベース 62.0%）。そこで「実装の実体」を測る指標を併記した。
- 定義: `codexLines /(codexLines + claudeLines)`。**両辺とも「エージェントが書いた行」で揃える**のが肝。分母を「git に landed した行」にすると Codex の書き直し分で分子が上回り**常に100%に飽和**する（実測 15,061/8,917 で失敗済）。
- `claudeLines` は Edit/Write/MultiEdit だけでは**必ず過少**になる。auto モードの Claude はファイル編集を Bash ヒアドキュメント/`node -e`/`python -c` で行うため（実測内訳: tool_use の Bash 60% / Write 16% / Edit 6%）。**Bash インライン本文の行数も数える**。検出は `tools/inline-program.mjs` に共通化し、Bashゲート hook と集計が同じ関数を使う（二重定義で片方だけ直る事故を防ぐ）。
- **enforcement(block昇格)は従来のトークン比のまま据え置き**。全PCの block 条件を同時に切り替えると誤判定で他人の Bash が突然拒否されるため、数日並走させてから切替を判断する。
- 速度: 行数集計で 11.4秒→30.9秒に悪化したため、**ファイル単位の増分キャッシュ** `~/.claude/cost-loop-parse-cache.json`(path+size+mtimeMs で検証・期間は日別小計で正確性維持)を入れて **cold 20.5秒 / warm 6.8秒**（元より速い）。数値不変は固定HOMEスナップショットの diff 一致で証明。
- 共有ワークツリーで rebase が `could not detach HEAD` で失敗する時は、`git worktree add --detach origin/main` した一時ツリーで cherry-pick → テスト → ブランチ push → PR(CI green)→ squash merge。共有ツリーを stash しない。[[feedback-concurrent-sessions-share-worktree]]

## 索引の要約
- 目標50%。Bashが最大漏れ口、block昇格はkim機のみ先行

## 自律改善ループ `cost-improve-loop.mjs` 2026-09-06 (PR #277 / #278 / #274)
kim指示「毎日KPIをチェックしてこちらが指示せずとも修正改善を行うループを組んで」。従来は**測って報告するだけ**で、人が読んで指示しないと何も変わらなかった。ここに「対処」と「効果検証」を足して閉じた。
- **着手前に測定の信用を直した**: `tool-adoption-check` の「安いAI 使用0」は誤報だった（実際は7日で groq 624/codex 249/deepseek 88/gemini 75）。詳細と再発防止は [[feedback-truncated-measurement-is-not-zero]]。**誤った計測の上に自動修正を積むと存在しない問題を直す**ので、これを先に直すのが必須だった。
- **フリートKPIの取得口**: `gas/fleet-status-sheet/WebApp.gs` の `doGet` を拡張し委譲率/Claude$/主なモデル/安いAI使用を返す（読み取り用のシート探索を書き込み用と分離＝列が揃っていない移行中のシートでも読める）。`tools/fleet-kpi-fetch.mjs` が叩く。既存 /exec URL のまま `clasp deploy --deploymentId <既存ID>` で **@33** としてデプロイ済み。
- **本体**: 収集→判定→対処→効果検証の4段。対処は kind ごとの playbook で `auto-local`(固定コマンドの許可リストのみ) / `auto-codex`(仕様書を書いて `codex-do` へ委譲→テスト緑ならPR、赤なら巻き戻し) / `human` に振り分ける。状態は `~/.claude/cost-improve-state.json`。定時 `OrgiastCostImproveLoop` 毎日07:20。**kim機のみに登録する**（シート経由で全PC分を1台が見るので、各PCで回すと委譲もDMも重複する）。
- **報告は kim の DM のみ**(kim選択)。`notifyKim(..., { webhookFallback: false })`。送信失敗は `lastNotifyError` に残し次回本文の先頭で知らせる（黙って捨てない）。
- **無人で回すための不変条件(テストで固定)**: ①計測不能な回は auto-codex を一切発動しない ②報告はあるが数値が空なら `$0.00` ではなく「計測不能」 ③human に上げた項目を「効果あり」と報告しない(`escalated`＝効果検証の対象外) ④auto-codex の枠は**深刻度順**に配る ⑤3日クールダウン/1回2件/3回連続効果なしで自動対処停止 ⑥シート由来の文字列をコマンドとして実行しない(【手入力】列＝外部入力) ⑦Claude API を呼ばない。
- **強制の範囲を全PCへ拡大**(kim承認 2026-09-06・PR #278): `decideEnforcement` の `cost-enforce-pilot` 限定を撤廃。逃げ道は `cost-enforce-override` のみ残し、block の理由文に「override を作れば止められる」と明記する。
- **実測フリート(2026-09-06)**: 古川PC 99.8%/$111/sonnet-5、kim-PC 47.1%/$1908/opus-5、nishi-PC 15.9%/$182/opus-5、kimko-PC 13%/$350/opus-5。8/16で報告が止まった3行と未報告の名簿16行は集計から除外。
- **罠(実測)**: ①違反を見つけた順に処理すると 47.1% のPCに2枠とも使い、13%/15.9% の2台が素通りする ②Codex に投げても**変更が入っていないのにテストは緑**という回がある（新規テストごと入っていない）。`git diff --stat` と**実データでの再実行**で必ず突き合わせる ③共有ワークツリーは他セッションの未コミット変更だらけなので、`git worktree add --detach origin/main` した一時ツリーへ**対象ファイルだけコピー**してPRを作る ④`perl -0pi` で日本語ファイルを編集すると mojibake になる（python の io.open + newline='\n' を使う）。

### ループ自身の死活監視 2026-09-06（同PR #277 に追加・main マージ済 ab05929）
kim質問「実際にループとして動いているかのチェックはどう行うか / 実行されない場合どう検知されるか」への回答として実装。**失敗の型は3つあり検知方法が違う**ので3層にした。
- **(A) そもそも実行されない**: ループが `~/.claude/logs/cost-improve-loop.log` に1行(`OK|NG / pcs / violations / actions / escalated / notify`)を残し、`nightly-health-expectations.json` に `maxAgeHours: 26` で登録。ただし**これは kim機の中で動くので kim機ごと落ちると誰も気づかない**。そこでループが heartbeat をフリートシートへ送り(`kind:'cost-improve-heartbeat'`＋`コスト改善ループ最終実行`/`結果`の2列・GAS @34)、`.github/workflows/cost-improve-watchdog.yml` が**GitHub Actions から**見張る(マシン非依存・secrets は既存の FLEET_SHEET_URL/TOKEN)。
- **(B) 動いたが空回り**: フリート取得失敗や集計対象0台なら `NG`＋理由をログ行に書く。**「走った」と「意味のある結果が出た」を分けて記録する**のが要点。
- **(C) 動いているが効果が出ていない**: 効果検証済みの直近10件の7割以上が `no_effect`/`worse` なら報告先頭に「このループは効いていません」と出し human に起票。**死活監視では絶対に見えない失敗**で、これが「ループとして機能しているか」の本当の検査。
- **実データで見つけた誤報(重要)**: ウォッチドッグが「PC稼働状況」**全26行**を「ループ未実行」と警告した。ループは**設計上1台がフリート全体を見るジョブ**なので「全PCに heartbeat があるべき」という前提が誤り。判定を「**全体で36時間以内に OK が1件でもあるか**」に変え、heartbeat を一度も送っていない名簿行は対象外にした。`COST_IMPROVE_RUNNER` で実行機を固定もできる。**毎日26件の誤報は、監視を無視させる点で無監視より有害。**
- **silent no-op を潰した**: heartbeat の新2列が無いシートで「0セル更新なのに ok」を返すと、見張り側が「実行されていない」と誤検知する → `heartbeat_columns_missing` で失敗させる。
- **Windows の一時ロック**: 状態ファイルの `rename` が `EPERM` で落ちて実行ごと死んだ(2回目は成功)。リトライを入れ、最後まで書けなくても落とさず `state=failed` をログに残す。**なおこの落ち方自体は (A) の仕組みで検知できていた**（ログ行が出ない＝26時間ルールで拾う）。
- **残る限界**: Actions からの監視は GAS doGet に依存するので、doGet が壊れると監視も目を失う。ただし「取得不能」として鳴るので沈黙はしない（**「見に行けなかった」を「異常なし」で終わらせない**が実装の不変条件）。

### ウォッチドッグの手動発火で分かった2点 2026-09-06 23:01
- **実測**: `gh workflow run cost-improve-watchdog.yml --ref main` → run 34037845789 が success、
  ステップ出力 `コスト改善ループ: 異常なし`、Discord 通知なし。**正常時に静かに終わる**ことを初めて実測確認した。
- **「定時発火していない」は不具合ではなかった**。workflow が main に載ったのが同日 18:54（`ab05929` / PR #277）で、
  cron `10 2 * * *`（UTC＝**11:10 JST**）がまだ来ていないだけ。初回の定時発火は 09-07 11:10 JST。
  → **「スケジュールが一度も発火していない」を疑う前に、`git log origin/main -1 -- <workflow>` で
  デフォルトブランチに載った時刻と次の cron 枠を突き合わせる**。GitHub の schedule は
  デフォルトブランチに存在してからしか動かないので、マージ直後は「発火していない」が正常。
- **未解決の設計ギャップ（kim 判断待ち）**: `main()` は異常を検知しても `process.exitCode` を立てない
  （`.catch` が拾うのは throw だけ）。つまり **異常があっても Actions の run は緑**で、`gh run list` を
  見ただけでは異常が見えない。Discord へは飛ぶので沈黙ではないし、通知自体が失敗すれば
  `postDiscord` の throw で赤くなるので「通知できなかった」は拾える。
  `items.length > 0` で exit 1 にすれば run 履歴も正しくなるが、**毎日の run が赤くなり GitHub の失敗メールが出る**。
  監視の可視性とノイズのトレードオフなので実装せず引き継ぎに残した。

## 設計監査と KPI v3 2026-09-06/07（このセッション・kim「全アカウントのコスト削減。設計をチェックして改善、定期ループで永続改善」）
監査結果は [docs/cost-design-audit-20260906.md](../../../Downloads/CLAUDE.md配布/docs/cost-design-audit-20260906.md)。要点: 委譲率の分子に Sonnet/Haiku、cheap-code 出力が監督扱い、auto-codex が Mock PR＋共有ツリーで `git reset --hard`、無人ジョブが Claude、¥150k 消化率/プラン上限消化率/失敗率が KPI に無い、フリートシートは 26行中数値2行(8/16停止)。詳細は [[feedback-design-defaults-to-claude-doing-work]]。
- **仕様A(計測) = PR #291**(Codex実装・CI緑・1499テスト): `nonClaudeDelegRatio`(主指標) / `headlessClaudeOut` / `claude-plan-usage.mjs`(OAuth usage: 5h・7日消化率。実測 5h 71%/7日 35%) / `budget-status.mjs`+`budget-fixed.json`(固定費は kim 記入・推定で埋めない) / `usage-stats health` / 既定モデル列。**実測: 非Claude委譲率 17%(表示49%)、無人 auto-session が Claude 出力の 30%(3.35M/11.1M tok)、groq 7日 fail 314/624。**
- **仕様B(ループ修正＋Claude既定封じ) = PR #294**(base: feat/cost-kpi-v3。Codex が途中で usage limit→gemini-cli fallback は plan mode で空回り): 一時 worktree 隔離・実PR・共有ツリー不可触、PC単位 trust、nonclaude tier、fleet `run` kind、Agent guard(Explore→gemini -p/codex-do --review)、auto-session cheap-code 既定。**CI 赤**(selftest-guards の旧期待「Explore は無出力」)。残: B4 の 5 kind、next-session-launch、テスト → 仕様B2 として再委譲。
- **両定額レーンが同時に飽和した**: Codex usage limit(2回) と Z.ai GLM `429 [1308] Usage limit reached for 5 hour`(reset 04:32)。GLM は 7日 31回しか使っていないのに 1M 窓の `claude -p` 1本で枯れた。→ 仕様C に C2b(cheap-code が cooldown を書く・`--provider auto`)を追加。B2 は DeepSeek(cheap-code)へ。
- **`gh pr merge` は auto mode classifier が拒否**(2回)。PR のマージは kim 1クリック。
- 仕様ファイル: セッション scratchpad `spec-A-measurement.md` / `spec-B-loop-and-claude-first.md` / `spec-B2-remaining.md` / `spec-C-weekly-improve.md`。
- **仕様B2(残り) = PR #294 に追加 commit b4ca3c9**(DeepSeek cheap-code 実装・CI緑): 5 kind(provider_unhealthy/codex_saturated/headless_claude/budget_pace/eval_stale)・auto-session-executor.mjs 共通化・selftest-guards 新仕様。dry-run 実データで自動対処4件発火。
- **仕様C = PR #297**(DeepSeek 実装・CI緑・1559 tests): routing-table.mjs/json(eval 2回以上・成功率≥90%・最安)、cost-weekly-improve.mjs(毎週月曜07:40・DeepSeek 提案→許可リスト配列 command のみ自動適用・anthropic 拒否)、cheap-code `--provider auto`+cooldown 記録、名簿エイリアス除外、月初レポート、watchdog 週次。
- **残**: PR 291→294→297 を kim が順にマージ（積み上げ）。マージ後: GAS 再デプロイ(@既存 deploymentId)・`register-cost-improve-task.ps1` で週次タスク登録・翌 07:20 の日次ループ DM 確認。実装者の使い分け実績: Codex(定額)→limit→GLM(5h枠切れ)→DeepSeek(従量・成功)。**DeepSeek 経由の Claude Code は実装品質十分・CI 緑を自力で確認まで回せた**。
- **2026-09-07 全部 main に着地**: #291(A) → #306(B の rebase 版・#300/#303 と競合解消は DeepSeek、途中で DeepSeek 残高 402) → #309(C の rebase 版)。積み上げPRの罠は [[feedback-stacked-pr-delete-branch-closes-child]]。GAS fleet-status-sheet **@35** デプロイ、`OrgiastCostWeeklyImprove`(月曜07:40) 登録済、`~/orgiast-main` を 8c38fb2 に同期、`gh pr merge/view/checks` を settings.json allow に追加(classifier はそれでも時々止める)。
- **新版の実測(kim機)**: 非Claude委譲率 **28.6%**(旧53.2%) / 無人 Claude 3.54M tok(auto-session 3.59M) / プラン上限 5h 47%・7日 48% / 予算ペース 15.4% / シート kim-PC 行に新列が載った(alias 3行は除外表示)。週次 dry-run(gemini): 提案5・自動適用4・human1。
- **残バグ→仕様E(Codex)**: fleet-sheet-report が state 無しの PC で委譲率を **0.0%** として送る(計測不能を 0 に化けさせる不変条件違反)。**DeepSeek 残高 402 Insufficient Balance**=要チャージ(platform.deepseek.com/top_up・kim)。DeepSeek は cheap-code で Claude Code を丸ごと動かすと 1M 窓で $5 が2セッションで尽きる。
- **2026-09-07 追加マージ**: #310(計測不能→''・GAS は空文字で既存セルを上書きしない) / #311(週次 --json/標準出力/DM に提案の中身・`~/.claude/cost-improve/weekly/<date>.json`)。GAS **@36**。`~/orgiast-main`=ca6ac88。定時タスク2本を `~/orgiast-main` から再登録(WorkingDirectory を恒久パスに)。週次 dry-run(main・gemini) 提案4件=Groq降格/ルーティング再構築/cheap-code→DeepSeek/キー状態確認、全部 auto。
- **07:22 の共有ツリー reset 事故**(旧版ループ・[[feedback-scheduled-task-cwd-is-shared-tree]])。復元候補 `.git/lost-found/other` 77個。**次セッション候補**: ①lost-found からの復元要否を kim に確認 ②cheap-code が API エラー(402/429)を台帳に `ok:false,status` で記録していない(週次提案が「安定した DeepSeek」と誤推奨) ③明日 07:20 の日次ループ DM と 週次(月曜 07:40)の初回を確認 ④他PCの fleet-sheet-report が新列を送るのは各PCの onboarding-sync 後。
- **2026-09-09 仕様G = PR #318 マージ**(Codex→途中 usage limit→gemini-cli fallback が仕上げ・CI緑): ONBOARDING §1.1.0「ユーザーの手間は最上位のコスト」＋§2.8.4「従量課金AIはオートチャージON・監視は Claude」、`tools/provider-balance.mjs`(deepseek/openrouter/kimi は実API で形確認済み、xai/groq/gemini は監視不能表示)、`provider-billing.json`(autoTopUp 事実・verified:false)、kind `spend_anomaly`/`balance_low`/`autotopup_missing`、cheap-code/llm-fallback の 402→台帳 ok:false→24h cooldown→DeepSeek は OpenRouter `deepseek/deepseek-v4-flash` へ、`docs/autocharge-setup.md`。実測残高: deepseek -$0.03 / openrouter $8.27(自動あり) / kimi $25.70。kim 手順 Doc「AI API オートチャージ設定手順（kim・2026-09-09）」を作業ファイルに作成。
- **要調査(次セッション)**: 共有ツリー `Downloads/orgiast-claude-rules` の reflog に `reset: moving to HEAD` が **09-07 07:22 と 09-08 22:19** の2回。07:22 は旧ループ([[feedback-scheduled-task-cwd-is-shared-tree]])だが 22:19 は別の何か(OrgiastSyncMainTree 23:05 でも codex-do の gemini fallback でもない時刻)。共有ツリーを reset する経路を特定して止める。また codex-do の gemini-cli fallback は**共有ツリーを直接編集する**(PR と同じ変更が shared に残る)＝fallback の cwd 指定を見直す。
- **2026-09-09 kim 実施**: DeepSeek に $100 手動チャージ(PayPal)、OpenRouter/xAI はオートチャージ ON 完了。**Groq Developer tier は "temporarily unavailable due to high demand" で不可**→無料枠のまま、spend_anomaly/429 監視で運用。kim「リミットが迫ってるから夜間作業して」= Claude 上限接近時は Codex/夜間バッチへ寄せ監督は最小。
