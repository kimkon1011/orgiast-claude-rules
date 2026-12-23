---
name: project-ai-executor-tools
description: Claudeの従量トークンを安い/無料/定額枠へ逃がすAI実行者ツール群(Codex/Gemini/Manus/DeepSeek/Ollama/Grok)。各PCヘルパー+キー所在+注意点
metadata: 
  node_type: memory
  type: project
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-10-26T10:21:19.776Z
---

目的＝コスト↓・品質↑（§1.13/§1.17.1）。各PCのClaudeが実装/推論/調査/軽作業を安い枠へ委譲する。`kimkon1011/orgiast-claude-rules/tools/` にヘルパー、各PCへは `install-orgiast.ps1` が導入。ONBOARDING §1.13ルーティングに明記(commit 16134ba)。[[feedback-model-routing-v2-empirical]] [[project-gemini-cli-integration]]

## 各ツール(2026-08-15 全て実機テスト済み)
- **Codex**(ChatGPT定額)＝コード実装の主。§1.17。
- **Gemini**(AI Studio無料枠)＝大文脈・Google検索。`GEMINI_API_KEY`(~/.gemini/.env)。無料枠はレート制限あり(429出る)。MCP `gemini-cli`。
- **Manus**(専用枠API)＝多段Web調査・エンリッチ。`tools/manus-research.mjs "調べること"`。api.manus.ai・header `API_KEY`・作成→ポーリング。キー=`~/.claude/manus.env` の MANUS_API_KEY(元はaujust .env.local)。**非同期で数分**かかる。
- **DeepSeek V4.1-Flash 移行（2026-10-23, PR #1038）**: API のモデルは `deepseek-flash` と `deepseek-v4-pro` の2つだけ。旧名 chat/v4-flash/reasoner は振替で、全ツールを `deepseek-flash` に明示済み。`deepseek-flash` は既定で推論あり → 旧 chat 相当は body に `thinking:{type:"disabled"}`（推論トークン0を実測）。小さい max_tokens だと推論で使い切って content が空になる。**Search/Fetch API**（`/v1/tools/search`・`/v1/tools/fetch`、各 $0.75/1000回、既存キー）を `web-search.mjs` に追加: auto 検索は4番目の予備、`--crawl` は deepseek→gsk（X 投稿も取れる）。`llm-ask --category transcript` は DeepSeek を除外（外部検証で話者取り違え12/20・Opus 0）。**Kimi 直API は 2026-10-23 残高切れ 429**、`llm-fallback` が start=kimi のとき OpenRouter `moonshotai/kimi-k3` を挟む（PR #1040）。
- **DeepSeek**(激安従量・Claudeの約1/15)＝安い推論・分類・抽出・下書き。`tools/deepseek-ask.mjs "指示"`(`--reasoner`で難推論)。OpenAI互換 api.deepseek.com。キー=`~/.claude/deepseek.env`。**要チャージ**(残高0だと402 Insufficient Balance。2026-08-15 kimが$5チャージ済)。platform.deepseek.com/top_up。
- **Ollama**(完全無料・ローカル)＝大量の軽作業(分類/整形/簡単生成)。`tools/ollama-ask.mjs "指示"`。localhost:11434。既定モデル qwen2.5:3b(~1.9GB)。**GPU/CUDA非互換で落ちるPCがあるのでヘルパーは `options:{num_gpu:0}` でCPU固定**。品質はSonnet未満＝軽作業限定。`~/.claude/ollama.env` の OLLAMA_MODEL。
- **Grok**(xAI)＝`llm-ask.mjs --provider grok` / 単体 `tools/grok-ask.mjs "質問"`(既定 grok-3)。api.x.ai OpenAI互換。キー=`~/.claude/xai.env` の XAI_API_KEY。**2026-08-20: `llm-fallback.mjs` の FALLBACK_CHAIN に Kimi の前で追加**(`groq→openrouter→gemini→deepseek→grok→kimi`, PR #24)。実測 91.7%/$0.001289/task/到達性36/36 で Kimi K3(80.6%/$0.001599) を品質・価格とも上回る。1番手 groq は無料枠超過429、2番手 openrouter は残高マイナス402 で受け皿が機能していないため、到達性36/36 の Grok を後段に置いて完走率を上げる狙い。旧記述「開発ROI低・常用しない」は実測で否定済み([[feedback_qwen_fleet_evaluation]])。
- **Cursor**＝見送り(Codexと役割重複のIDE・2026-08-15 kim判断)。
- **Kimi**＝不採用(遅すぎ・優位性なし・オフライン実験枠)[[feedback-model-routing-v2-empirical]]。

## 残タスク: Mac版インストーラ(2026-08-17 古川/佐藤がMac手順を要望)
現行 install-orgiast.ps1 はWindows PowerShell専用でMac不可。Mac版は"移植"が必要: ①brew install git node (winget代替) ②定時起動=launchd/cron (schtasks代替) ③フック(.ps1)のWindows依存除去=`$env:USERPROFILE`→`$HOME`/`C:\`パス/`%APPDATA%`/pwsh前提を全部クロスプラットフォーム化(or bash/nodeへ移植) ④再起動=osascript/shutdown -r。中規模実装→**新セッションでCodexに移植させ、Mac実機(古川さん等)で検証**(テスト用Macが手元に無いので実機検証必須[[feedback-test-under-real-runtime-conditions]])。Discord当面返信「Mac版は準備中・今週中に用意」。

## 配布(install-orgiast.ps1・2026-08-15 UX確定)
配布メッセージ(`~/Downloads/オージャスト配布メッセージ.txt`)にキーを全部埋込→メンバー操作は「最後のCodexログインで seisaku-team@orgiast.jp を選ぶ1クリックだけ」。各キーは公開リポに載せず配布メッセージに埋込。[[feedback-no-coercive-distribution-design]]
- 埋込env: `ORGIAST_WEBHOOK/MANUS_KEY/DEEPSEEK_KEY/GROK_KEY/GEMINI_KEY`。**Gemini鍵は共有1本を埋込**(kimの`~/.gemini/.env`のAQ.鍵)で鍵作成画面を省略。全アカウント seisaku-team@orgiast.jp 共有=共有課金でkim合算(kim承認済)。
- **リポ取得はZIP方式**(`archive/refs/heads/main.zip`をExpand-Archive)。git cloneはWindows Defenderが`.git/objects/pack`をロックし「Unlink failed…try again?(y/n)」でPCに疎い人が詰まるため廃止(実機で発生)。git cloneは--depth1リトライfallbackのみ。
- **最初のy確認は廃止**(説明文は表示のまま=透明性維持、貼付実行=同意)。**Ollama導入は隠しcmd(`Start-Process -WindowStyle Hidden`)で裏側DL**=1.9GB取得で画面がフリーズしない。**Codexログインも自動起動**(`cmd /k codex login`、y廃止)。
- **再起動はCodexログイン完了を確認してから**(2026-08-16f/d140cfc): 旧版は180秒盲目タイマーでログイン未完了のまま再起動する事故→修正。`~/.codex/auth.json`の`tokens.id_token`を最大10分ポーリングし、確認できたら30秒後に再起動、未ログインなら**再起動しない**(手動再起動を案内)。=Codexログイン検証方法そのもの(auth.jsonにトークン有無)。
- **フリート管理 `tools/fleet-poller.ps1`(2026-08-16g/5518a55)**: 各PCで**夜間03:15に1回**自動実行(コスト最小・LLM呼び出しゼロ)。①kim指示不要で日次 verify-setup を回し設定チェック結果(OK/NG)をDiscordへ自己報告 ②公開`fleet-command.json`(リポ直下)に承認済みタスク(runId+task+targets)が積まれていれば実行し結果を返す。**ホワイトリスト方式**(verify-setup/rules-resync/cost-report のみ・任意コマンドは実行しない=RCEにしない/§1.1)。CRD(Chrome Remote Desktop)は自動化API無=Claudeから叩けないので、この"公開rawキュー読取+Discord webhook書込"方式(各PCに新キー不要・NAT越え不要)で全PC集約。定時登録=install-orgiast.ps1(OrgiastFleetPoller task)、kim機のみ手動1行。kim/Claudeがfleet-command.jsonのtask+runIdを更新して全PCへ配る。
- **重大バグ(2026-08-16h/0f0ead5 で修正)= PS5.1の`Set-Content -Encoding UTF8`はBOMを付ける → settings.json/*.envにBOM混入 → node/Claude CodeのJSON.parse・env読取が失敗 → Claude Code起動不能("Subprocess initialization did not complete within 60000ms")**。真因を実地(メンバーPC)まで見ずに配布した反省[[feedback-test-under-real-runtime-conditions]]。対策: インストーラ末尾で全config/envのBOMを除去(`TrimStart([char]0xFEFF)`+`WriteAllText(UTF8Encoding($false))`)、fleet-poller.ps1も先頭で自己修復(schtask実行なのでClaude Code壊れてても直る)、verify-setup.ps1に「settings.json/.claude.json のJSON.parse可否」チェック追加。既設PC復旧=BOM除去1行 or 新コマンド再実行。config書き込みは常にBOM無しWriteAllTextを使う(Set-Content -Encoding UTF8禁止)。
- **npm i -g のハング対策**: `Start-Process cmd /c 'npm i -g ...' -PassThru` + `WaitForExit(180s)`でタイムアウト(遅い/切れるネットで固まらない)。**codex login は新cmdがnpmグローバルbin(%AppData%\npm)をPATHに持たず「codexは認識されていません」→ フルパス`(Get-Command codex).Source`で起動**。codex未導入なら10分待たずログインskip。
- **総合検証 `tools/verify-setup.ps1`**: キー8種/hook4種配置/settings.json登録6種/Gemini MCP/夜間バッチ定時タスク/Codex CLI/Codexログイン を OK/NG で一覧表示(約25項目)。インストーラ末尾で自動実行+いつでも `powershell -File ~/orgiast-claude-rules/tools/verify-setup.ps1` で再確認可。NGは配布コマンド再実行で回復(冪等)。※PS5.1のUTF-8日本語誤読を避け照合はASCIIトークン(orgiast)で。
- **Codexはトークン共有しない**(ChatGPT定額枠ログイン。auth.json配布はToS=アカウント共有でBANリスク＋refreshで他PCを勝手にログアウト。→各PC1回のブラウザ選択=OAuth初回同意の許容枠に留める)。2026-08-15 kim「1クリックで」決定。

## 統合ヘルパー llm-ask.mjs(2026-08-16・艦隊拡張)
`tools/llm-ask.mjs`＝1本で複数プロバイダを叩くOpenAI互換CLI。`node llm-ask.mjs --provider <name> "指示" [--model X]`。5本バラバラでなく統合(ファイル増殖回避)。commit e61d5e7。
- **openrouter**: 1キーで413モデル・無料19本(実在確認)・最安ルーティング。既定 meta-llama/llama-3.3-70b-instruct。キー=~/.claude/openrouter.env の OPENROUTER_API_KEY。**要キー**(openrouter.ai/keys)。
- **groq**: 超高速LPU・量産向け。既定 llama-3.3-70b-versatile。~/.claude/groq.env。**要キー**(console.groq.com/keys・無料枠大)。
- **gemini**: Flash(激安・1M・高速)。**既定 gemini-3.7-flash**(gemini-2.x系は新規キー不可・要3.x)。キーは ~/.gemini/.env の GEMINI_API_KEY 流用。実測5秒・実働✅。
- **kimi**: K3。special=kimiで `reasoning_effort=none`+temp0.6を自動付与(既定onは遅い)。~/.claude/kimi-api.env。実測1.3秒・正常JSON✅。
- **mistral**: Codestral/large(安いコード補助)。~/.claude/mistral.env。**要キー**(console.mistral.ai)。
- 未受領キー(openrouter/groq/mistral)受領後: ~/.claude/*.env保存→実測→install-orgiast.ps1とdistribution messageに一括追加(走行中の逐次配布はしない[[feedback-distributed-script-cache-and-versioning]])。

## 教訓(テストで発見・修正)
- ヘルパーの引数解析: `--flag`が無い時にindex0(本体)をskipする境界バグ→ `if(i>=0)`で囲む。
- Windows node で process.exit(1)を非同期中に呼ぶと `Assertion failed(libuv async.c)`→ `process.exitCode` に。
- Ollamaは各PCのGPU相性でクラッシュ→CPU固定が確実。
- **作ったヘルパーは必ず実キーで実行テストしてから完了**(§1.18・テスト忘れ防止Stopフックで各PC強制)。
- **~/.claude.jsonのMCP登録**: PS5.1の`ConvertFrom-Json`は肥大した(数MB級)~/.claude.jsonで落ちる(maxJsonLength)→gemini-cli MCP登録が黙って失敗。対策=ConvertFrom-Json優先→失敗時`System.Web.Script.Serialization.JavaScriptSerializer`(MaxJsonLength=MaxValue)にフォールバック。**JavaScriptSerializerはPS7(.NET Core)には無い**のでPS5.1限定、PS7はConvertFrom-Jsonが無制限で通る=二段で両対応。書き込みは`UTF8Encoding($false)`でBOM無し(NodeのJSON.parseはBOMで壊れる)。2026-08-15 PS5.1実機で大小両パステスト済(commit 4ad05f4)。
- **配布物の反映**: ~/.claude変更(ルール/hook/MCP)は次にClaude Codeを開く/新セッションで自動ロード。実行中セッションの強制ホットリロードはハーネス制御で不可(permission mode同様)=「今すぐ再起動する」と言わない。設定/PATH確実反映のためインストーラ末尾で自動再起動(180秒猶予+shutdown /aで中止可)。
- **PSのparam既定`$env:X`は配布実行文脈で束縛が揺れることがある**: 新規PC(既存~/.gemini/.env無し)で埋込Gemini鍵が`param($GeminiKey=$env:ORGIAST_GEMINI_KEY)`経由だと空になりプロンプトに落ちた。対策=paramに頼らず`$env:ORGIAST_GEMINI_KEY`を直接フォールバック参照。埋込値系は必ずenv直読みも併用(2026-08-16 93832df)。
- **gemini-cliのグローバル導入は任意**: MCP`@choplin/mcp-gemini-cli --allow-npx`がnpxで必要時取得するので、`npm i -g @google/gemini-cli`が失敗してもGeminiは動く→失敗を警告でなく「MCP経由で動く」と案内。Codex CLIは必須(codex login)。
- **配布スクリプトのバグは"新規環境の模擬"でテストする**: 開発機は既存ファイル(~/.gemini/.env等)があり成功に見えて、まっさらなPCで失敗する。USERPROFILEを空dirに差し替えて新規PCを再現してから配布可と言う。

## Cerebras Code(定額 $50/月)を連鎖に追加 2026-08-20 (PR #27 マージ済 5e531ae)
`llm-ask.mjs --provider cerebras`(OpenAI互換 `https://api.cerebras.ai/v1` / model `zai-glm-4.7`)。**FALLBACK_CHAIN では groq の直後(2番目)**=定額なので従量(openrouter以降)より先に試す。キー未設定でも次候補へ正常フェイルオーバーする(実測)ので購入前に配布して安全。キー=`~/.claude/cerebras.env` の CEREBRAS_API_KEY、配布は `ORGIAST_CEREBRAS_KEY`(install-orgiast.ps1/.sh)。プラン: Pro $50(50RPM/1M TPM/24M tok/日)・Max $200(120RPM/120M tok/日)。実装はCodexへ委譲→**origin/main の PR #24(Grok追加)を巻き戻さないよう専用worktreeで再適用**しClaude側で検証(22/22 pass・BOM無し実測・raw配布URL検証)。※ローカル checkout が origin より遅れている状態で worktree の diff をそのままPRにすると先行PRを巻き戻す。
- あわせて BOM除去対象に `kimi-api.env` 漏れを修正(Claude Code起動不能を起こす既存バグの同型)。
- **OpenRouter は残高0で HTTP402**(「This account never purchased credits」)=要チャージ。groq へ自動フェイルオーバーするため実害は冗長性の喪失のみ。groq は健全(既定 `openai/gpt-oss-120b`)。
- Manus/Kimi 定額会員は**買わない**判断(理由: [[feedback-flat-rate-capacity-over-metered]])。

## Z.ai GLM Coding Plan(定額$18/月)を追加 2026-08-20 (PR #31 マージ済 248332b)
- `llm-ask.mjs --provider glm`。base は **必ず coding エンドポイント** `https://api.z.ai/api/coding/paas/v4`。汎用の `api/paas/v4` / `api/openai/v1` は同じキーで認証が通るが**サブスク枠でなくウォレット残高から従量課金される**(既知の課金事故)。model 既定 `glm-5.2`。キー=`~/.claude/zai.env` の ZAI_API_KEY、配布は `ORGIAST_ZAI_KEY`。
- **`tools/glm-code.mjs`** = Claude Code 自体を定額枠で走らせる実行者。MEMORY.md+関連memoryを同梱して `claude -p` を起動し、`ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic` と `ANTHROPIC_AUTH_TOKEN` を **spawn する子プロセスの env だけ**に注入する(グローバルに書くと監督セッションが気づかずGLMに切り替わる)。未契約は exit 3 で自動課金しない。
- FALLBACK_CHAIN の順は groq(無料) → glm(定額) → cerebras(定額) → 従量。
- **契約は未実施**(kim承認済み・鍵待ち)。[Z.ai 購読](https://z.ai/subscribe) / [APIキー](https://z.ai/manage-apikey/apikey-list)。Lite $18 / Pro $72 / Max $160。
- **Cerebras Code は 2026-08 時点で Pro/Max とも sold out**(需要過多でサインアップ停止)。プロバイダ実装だけ入れてあるので再開したら鍵を置くだけ。cloud.cerebras.ai の "$10+$5" は Inference の従量課金で別物。
- **OpenRouter は残高 -$0.21・トランザクション0件で課金未成立**(seisaku-team@orgiast.jp)。Auto Top-Up が enabled(残高$5未満で50クレジット自動追加)なのにカード未登録で発火していない=**カードを入れた瞬間に$50課金される**ので意図してから。groq へ自動フェイルオーバーするため実害は冗長性の喪失のみ。

## 索引の要約
- llm-ask.mjs(--provider)

## 🚨 Z.ai GLM Coding Plan は「配布」できない（2026-09-03 決済画面の規約で判明・上の配布方針を撤回）
z.ai の購入画面 Account Usage Policy 原文: "The GLM Coding Plan is **strictly limited to use by the subscriber** within
officially supported products. **Any sharing, resale, transfer, or third-party access is strictly prohibited.**
Any improper, unauthorized, or policy-violating use may result in **immediate account restriction or suspension with no refunds**."
＝**`install-orgiast.ps1` に `ORGIAST_ZAI_KEY` を埋めて全PCへ配る計画は規約違反**（凍結＋返金なしのリスク）。他の埋込キー
(GEMINI/GROQ/DEEPSEEK 等の従量API)と同じ扱いにしてはいけない。**1契約=1人**。複数PCで使うなら台数分契約する。
kim機は単独で out 11M tok/7日を出す最大のコスト源なので、**1契約を kim機だけで使うのでも投資は回収できる**。

**公式サポート対象のエンドポイント(docs.z.ai/devpack/faq)**: Claude Code / Goose は `https://api.z.ai/api/anthropic`、
その他ツールは `https://api.z.ai/api/coding/paas/v4`。**それ以外で使うと error 1113 (Insufficient Balance)** が返る
＝1113 は「残高不足」だけでなく「対象外ツールからの利用」でも出るので、切り分けを間違えない。
未契約キーでの実測(2026-09-03)も `HTTP429 code:1113 "Insufficient balance or no resource package"` だった＝配線は正しく、契約が無いだけ。
枠は**購入日起点の7日サイクルでリセット**、使い切ったら残高に流れず次のリフレッシュ待ち。**購入後は未使用でも返金不可**。

**決済が通らない時の切り分け(2026-09-03 実害: どのカードも declined)**: ①**年払いページ(`/payment?productId=...`)を開いていないか確認** —
年払いは一括で大口になり日本のカードは初回海外決済で弾かれやすい。月払いに切り替えて再試行するのが最初の手。
②公式FAQに「Fees deduct first from **credits, then cash balance**, then linked payment methods」とあるので、
**先にアカウント残高をチャージしてから plan を買う**と別の決済フローを通せる。③デビット/プリペイド/JCB/AmEx は弾かれやすいので
3Dセキュア登録済みの Visa/Mastercard クレジットで。④それでも通らなければ z.ai フッターの Discord / Contact Sales。

## ✅ Z.ai の代わりは DeepSeek の Anthropic 互換エンドポイント（購入ゼロ・2026-09-03 実測）
**Z.ai は決済が通らず契約不能で確定**（カード Mastercard ...1109 が z.ai の決済代行と3Dセキュアを成立させられない。
年払い→`Your card was declined` / 月払い$18→`A processing error occurred` / **残高チャージ$3→`unable to authenticate your payment method`**
＝**$3 でも落ちたので金額の問題ではない**。別発行会社のカードを用意する以外に手が無いので追わない）。

**DeepSeek が Anthropic 互換エンドポイントを持つ**ので、Z.ai に払う目的（Claude Code 本体を安いレーンで走らせる）は購入ゼロで達成できる。
```
POST https://api.deepseek.com/anthropic/v1/messages
  x-api-key: <DEEPSEEK_API_KEY> / anthropic-version: 2023-06-01
→ HTTP 200 {"type":"message","model":"deepseek-v4-flash","content":[{"type":"text","text":"4"}],"usage":{...}}
```
**`tools/cheap-code.mjs`**（実装=Codex / 検証=Claude・テスト6/6 pass）= `--provider deepseek|glm` で
`claude -p` を安いレーンで起動する。**env は spawn する子プロセスだけに注入**（グローバルに書くと監督が気づかず切り替わる）。
`--prompt-file` 対応、`--dry-run` あり、キーは出力・台帳に一切出さない、executor台帳に記録。
実測: `4` / `7` を正答・exit 0・台帳に `provider:"deepseek", model:"deepseek-v4-flash"` 記録。

**罠1: モデル名がカタログ外だと窓を 200k と仮定され早期に auto-compact される。**
DeepSeek v4 系は公式 pricing で **context 1M / max output 384K** なので
子 env に `CLAUDE_CODE_MAX_CONTEXT_TOKENS=1000000` を明示する（対応済み）。警告が消えることで確認できる。
**罠2: 別名 `deepseek-chat` ではなく実モデル名 `deepseek-v4-flash` を既定にする**（別名がどの世代に張り替わるか読めない）。高品質は `deepseek-v4-pro`。
**罠3: 遅い。** 些末なタスクでも **95秒**かかった（台帳 secs 実測）。人が待つ対話用ではなく、夜間バッチ・機械的作業向け。

**現行モデルと単価(2026-09-03 公式)**: `deepseek-v4-flash` / `deepseek-v4-pro` / `deepseek-v4-flash-vision-exp`、いずれも 1M context。
off-peak 単価(1Mtok): flash 入力$0.22・キャッシュヒット$0.007・出力$0.66 / pro 入力$0.66・出力$1.98。
**⚠️ peak帯は「01:00-04:00 と 06:00-10:00 UTC の平日」で、それ以外が半額**＝
既存メモリの「off-peak = UTC16:30-00:30」という記述と食い違う。`batch-run.mjs` の時間帯判定は**要再確認**（未修正）。

## ✅ Z.ai は契約できた — **カードが全滅しても PayPal で通る**（2026-09-03 上の「打ち切り」を撤回）
**海外SaaSの決済でカードが通らない時は、諦める前に PayPal を探す。** これが今回の最大の学び。
カードは全パターン全滅（年払い→`Your card was declined` / 月払い$18→`A processing error occurred` /
**残高チャージ$3→`unable to authenticate your payment method`**＝金額の問題ではなく3Dセキュアが成立しない）。
**PayPal 経路に切り替えた瞬間に通った**。以後 z.ai / 中国系 SaaS でカードが弾かれたら即 PayPal を試す。

**契約内容**: 年払い $216 → **30% Off で $151.2（実質 $12.6/月・月払い$18より安い）**。1年コミット・返金不可。
**契約アカウントは kim@orgiast.jp**（seisaku-team 側のキーは 1113 のまま＝プラン無し）。
どちらのアカウントに紐づいたかは**両方のキーで `api.z.ai/api/anthropic` を叩き 200 が返る方**で判定できる。
`~/.claude/zai.env` を**契約側(kim)のキーに入れ替え済み**、旧 seisaku 分は `zai-seisaku.env` に退避。

**モデルは `glm-5.2` ではなく `glm-5.3`**（`glm-5.2` を指定しても応答は glm-5.3 が返る）。
`cheap-code.mjs` / `glm-code.mjs` / `llm-ask.mjs` / `llm-fallback.mjs` の4本の既定を一括で glm-5.3 に更新済み。
GLM-5.3 は公式で **context 1M / max output 128K**、かつ **常に reasoning 有効**（`reasoning_effort` は low/high/max から選ぶ）。

**実測（cheap-code.mjs 経由で `claude -p` が定額枠で走る）**: `9` / `5` を正答・exit 0・
台帳に `{"provider":"glm","model":"glm-5.3","secs":108}`。DeepSeek 側は 95秒、GLM は 108秒＝**どちらも遅い**ので
人が待つ対話用ではなく夜間バッチ・機械的作業向け。窓は両 provider とも `maxContextTokens: 1000000` を子 env に明示して
「200k と仮定して早期 auto-compact」を回避済み（警告が消えることで確認できる）。

**残: 配布はしない**（1契約=1人。上の Account Usage Policy 節のとおり sharing/third-party access は凍結＋返金なし）。
