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
