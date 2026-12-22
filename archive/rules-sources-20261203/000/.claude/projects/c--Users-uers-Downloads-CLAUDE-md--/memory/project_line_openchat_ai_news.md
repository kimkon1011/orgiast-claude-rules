---
name: project-line-openchat-ai-news
description: LINE生成AIオープンチャットの投稿をトーク履歴エクスポート経由で取り込み、夜間に安いAIで選別・要約してセッション冒頭に作り置き表示する仕組み（2026-08-27 エクスポート方式で実装完了・kimの初回投入待ち）
metadata:
  node_type: memory
  type: project
  originSessionId: 4ce2919e-4d53-47f6-9a1e-b3c19633d3a0
  modified: 2026-10-26T12:16:14.997Z
---

LINEのオープンチャット（生成AI系）に流れる最新情報を、コスト削減・品質改善の判断材料として自動で取り込む仕組み。
**入口は「トーク履歴のエクスポート(.txt)」**（2026-08-27 に通知転送方式から切替・実装完了）。

## 取得経路の結論（再調査しないこと）

- **LINE Messaging API はオープンチャット非対応**。Bot参加もWebhookも不可。公式経路は存在しない
- **非公式クライアント(CHRLINE等)は規約違反＋BANリスク**のため不採用
- **通知転送(MacroDroid)は成立しない**。配線は完全に正常（他トークは実際に届いた）が、対象オープンチャット（1,366人）だけ投稿があるのに通知が0件。**ADBで端末の通知履歴24時間分を全数確認しタイトル54種類に当該チャットは皆無**。Android設定・LINE設定は全部シロ。LINEには「オープンチャットのメッセージ通知」トグル自体が無い → **LINE側が大規模オープンチャットの通知を抑制していると判断**。設定では解決不能
- **PC版LINEも読めない**（2026-08-27 実測）。①Windows通知DB `%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db` のハンドラ338件に **LINE本体の通知は1件も無い**（あるのは Phone Link 経由の LINE公式アカウント `com.linecorp.lineoa` だけ）。②`ToastMessageWindow` は実際に出現する（1〜2分に1回＝**PC版にはメッセージが届いている**）が、**子孫6要素すべて Name/Value が空**で UI Automation ではテキストが取れない。メインの `AllInOneWindow` も同様（子孫125要素すべて空）。③ローカルDB `Data/db/*.edb`（215MB, SQLite WAL付き）は暗号化。④UI文言は `LINE.exe` に平文で無く QMLリソース内（`トーク履歴`/`Export chat` いずれも0ヒット）
- OCRは本文が切れる・壊れやすいので不採用（エクスポートは全文かつ取りこぼしゼロ）

## 構成（2026-08-27 実装）

パーサ1つを2つの入口で共用。**claude-mobile リポに集約**（コミット `04a0cca`。リモート無しのローカルリポ）。

- `lib/line-export-parser.mjs` — エクスポート .txt のパーサ。**日本語(PC版)/英語(Android版)両対応**、タブ区切り、日付行＋`HH:MM`、`午前/午後`と`AM/PM`、複数行メッセージの連結、システムメッセージ除外
- `lib/line-store.mjs` — allowlist照合・月ファイル追記・dedup。`line-ingest/route.ts` からも使う共通ロジック
- `app/share/route.ts` — **Web Share Target**（スマホ経路）。`[LINE]`＋`とのトーク履歴|Chat history of|保存日時|Saved on` で判定し、**該当しないものは既存の画像共有フローへそのまま流す**。上限20MB
- `scripts/import-line-export.mjs` — **PC経路**。`~/.claude/line-openchat/inbox/*.txt` を取り込み `processed/` `rejected/` へ振り分け。`--days N`(既定14) / `--all` / `--dry-run` / `--file`
- `public/manifest.json` — `share_target.params.files.accept` に `text/plain` と `.txt`。**`short_name` は `Claude PC`**（Anthropic公式Claudeアプリと共有シートで混同するため改名）
- 蓄積先とレコード形式は従来どおり `~/.claude/line-openchat/<YYYY-MM>.jsonl` の `{id, chat, sender, text, ts, receivedAt}`
- 夜間: `orgiast-claude-rules/tools/nightly-batch.ps1` が **import → line-digest の順**で実行（PR #83 / main `81c8c09`）。claude-mobile が無いPCは静かにスキップ

## 【2026-09-27】入口をGoogleドライブ経由に切替（PWA共有は9/20以降ファイルが届かない）

9/20以降、PWA共有は `fileCount:0`（タイトルだけ届く）。manifest accept 拡張(c360a32)とPWA入れ直しでも直らなかった。
→ 第2経路: LINE → Export → Drive → `LINE取り込み` フォルダ → PCの `H:\マイドライブ\LINE取り込み`（`LINE_DRIVE_INBOX` で上書き可）。
`import-line-export.mjs` が夜間に走査し、processed/rejected へ移動、60秒未満はスキップ（コミット 6a173dc）。E2E（実Drive・実ファイル・重複104件）確認済み。
PWA共有の原因調査（adbでintent/MIMEを見る）は、kim が困らない限り再開しない。

## 【確定】Android版エクスポートの実フォーマット（実物で確認済み・推測しないこと）

2026-08-27 に実機(Galaxy / 英語UI)の出力を実際に読んで確定した。**タブ区切り。`<TAB>` は実タブ**。

```
[LINE] Chat in 生成AIオープンチャット ChatGPT/Claude/Gemini/Grok/Copilot
Saved on: 8/27/2026, 8:57 PM          ← PM の直前は U+202F (NARROW NO-BREAK SPACE)

Fri, 3/13/2026                        ← 曜日略称 + カンマ + M/D/YYYY（年が最後・米国式）
21:01<TAB>送信者<TAB>本文
本文の続き（タブ区切りの時刻で始まらない行）

空行をまたいでも同じ投稿の続き            ← ここが3つ目の罠
21:08<TAB>送信者<TAB>本文
21:22<TAB>送信者<TAB>[Sticker]         ← 除外対象
```

**実装が外していた3点**（どれも「ありそうな形」を推測して書いたのが原因）:
`Chat history in` ではなく **`Chat in`** / 日付行は `YYYY/MM/DD` ではなく **`Fri, 3/13/2026`** / 継続行は**空行で切れない**。
日付行を1つも認識できず**全メッセージが捨てられて無言で0件**になった。

実測値（2.21MB / 31,166行 / 2026-03-13〜08-27 の168日分）:
`dateLinesFound=168` / `messages=17,471` / `skippedSystem=1,805` / `continuationLines=11,719` / 複数行の投稿4,311件 / パース85ms。
`19,276（時刻行の総数）- 1,805（システム）= 17,471` で取りこぼしゼロを確認。

**教訓**: fixture のテストが全部通っていても、実物では0件だった。
**外部フォーマットを相手にするときは、実物を1つ手に入れるまで「動いた」と言ってはいけない。**
そのために失敗検体の保存（`inbox/rejected/`）を先に入れておくこと（これがあったので kim に3回目をやらせずに済んだ）。

## 実装上の罠（同じ穴を掘らないこと）
- 🔴 **claude-mobile は `next start`（production build）で常駐している。コードを直しただけでは `/share` に届かない**。
  `npm run build` → ポート3939のプロセスを kill → `npm start` まで必要。
  **CLI(`import-line-export.mjs`)はソースを直接読むので先に直る**ため、**CLIだけで検証すると「直った」と誤認する**。
  実際に日付行の修正でこれが起きた（CLIでは17,471件パースできるのに `/share` は「0件」のまま）。
  変更のたびに**実HTTPで `/share` を叩いて確認する**こと（軽量な検証用txtで十分）

- 🔴 **エクスポートのヘッダ行の形式を推測してはいけない**。実機(Galaxy/英語UI)の初回試行は
  `chat-name-not-found` で 400 になった。ヘッダは `<name>とのトーク履歴` でも `Chat history of <name>` でも
  **なかった**（実物は未確認）。公式ヘルプにも形式の記載はない。
  **正解は「ヘッダ行全体を `allowedChat` に渡す」**こと（部分一致なので `生成AI` が行内にあれば通る）。
  チャット名は保存されない設計なので厳密な抽出は不要 = 形式非依存にできる。抽出は補助に格下げ済み
- **日付行も複数形式ある**。`2026/08/27(木)` だけでなく **`2026.08.27 Thursday`（括弧なし・スペース＋曜日名）**が
  存在する（line-chat-parser の解説）。認識できないと**全メッセージが捨てられて0件**になる。
  一方で `保存日時：2026/08/27 19:40` / `Saved on: 2026/08/27 4:14 AM` を日付行として拾わないこと
  （曜日側は数字とコロンを含まない語に限る）
- **失敗時に実物を残す仕組みが無いと、userにやり直しを繰り返させる**。1回目の失敗で実ファイルが手元に無く、
  形式を推測で直すしかなかった。現在は「解釈0件」でも `inbox/rejected/` に実ファイルを保存し、
  画面にヘッダ1行目と `dateLinesFound` を出す。**外部フォーマットを相手にするなら失敗検体の保存を最初から入れる**

- **CLIは `.env` を読まない**。Next.js は route のために自動で読むが素の node は読まないため、`LINE_INGEST_ALLOW_CHATS` が空になり `allowedChat` が全件 null → **夜間バッチが全ファイルを静かに rejected にする**。`import-line-export.mjs` の `loadAllowlistFromEnvFile()` で allowlist だけ読んで解決済み。共有ロジックをCLIから呼ぶときは必ず環境変数の供給経路を確認する
- **id には日時を含める**（`sha256(chat\0YYYY-MM-DD\0HH:MM\0sender\0text)`）。既存の通知経路の id は日時を含まないが、エクスポートは全履歴を毎回含むので、日時が無いと**同じ文を別日に再投稿したものが1件に潰れる**。逆に dedup は**全月ファイルを読む**必要がある（月をまたぐ重複が防げない）
- `allowedChat` の戻り値は**allowlistの項目そのもの**（部分一致した candidate）。だから `record.chat` は常に `生成AI` になり、**実チャット名は保存されない**（プライバシー設計として正しいが、テストデータと実データを chat で区別できない）
- `manifest.json` の `share_target.params.files` は**同じ `name` で複数エントリを書かない**（Chromiumが2つ目を無視しうる）。1エントリの `accept` 配列にまとめる
- **PWAを既に追加済みだと古い share_target が残る**。共有先一覧に出ないので、一度 `Uninstall` して追加し直す必要がある（手順書に明記済み）
- LINE公式仕様: **"Only the messages that currently appear in the chat will be saved"** ＝画面に出ている分しか保存されない。エクスポート前に少し上へスクロールさせる

## プライバシー設計（崩さないこと）

**2026-09-08: allowlist は `生成AI,AI研究所,仕事効率化` の3件**（kim の明示指示で `[LINE] AIとビジネス/仕事効率化のトーク` を追加）。
`record.chat` には allowlist の項目名が入るので、**データ上はチャットごとに区別できる**（digest は混ぜて要約する）。
allowlist を広げるのは「本文をディスクに保存する対象を増やす」ことなので、**勝手に足さず必ず kim に確認する**。
2026-09-08 時点で `inbox/rejected/` に溜まっていた過去の未取り込み分（AI研究所1件・仕事効率化2件、計111件）は
allowlist追加後に `scripts/import-line-export.mjs --file <path>` で再取り込み済み。

`LINE_INGEST_ALLOW_CHATS` に一致した分だけ通す。**未設定なら全拒否(fail-closed)**。対象外は**本文も名前も保存しない**（診断ログにハッシュ6桁のみ、AI系らしい語を含むか20文字以上のときだけ名前）。
**値は既に `生成AI` が設定済み**（claude-mobile `.env` / 2026-08-23。`.env.bak.2026-08-23-allowlist` が痕跡）。部分一致なので実名 `生成AIオープンチャット ChatGPT/Claude/Gemini/Grok/Copilot` にマッチする。

## 手順書

`claude-mobile/SETUP-LINE-GALAXY.md`（gitignore済み・トークンは含まなくなった）。
秘書PWAの **`https://claude-pc.tailc5d751.ts.net/line-setup`** で読める（Cookie `cm_token` 認証必須。未認証には手順を一切出さない）。
**kim の Galaxy は英語UI**なのでタップ項目は英語ラベルのまま書く。
毎回の操作: 対象オープンチャットを開く → 少し上にスクロール → `≡` → `Export chat history` → 共有先で `Claude PC` → 「新規 N件 / 重複 N件 / 期間外 N件」。

## 検証済み（2026-08-27）

Layer1: `node scripts/test-line-export-parser.mjs` → 日本語3件/英語2件/冪等性3件。JST換算（04:12 JST = 前日19:12Z）も検証。
Layer2: 実HTTP・実ファイルで両経路を確認 — 未認証303 / allowlist不一致400 / 成功「新規1件」/ 再投入「重複1件」/ PC経路「取り込み1ファイル・新規1件・拒否1ファイル」exit 0 / processed・rejected への移動。**検証データは本番 jsonl から完全ロールバック済み**（月ファイル削除、inbox 掃除）。
Funnel経由の `manifest.json` と `/line-setup` の実描画も確認（`short_name: Claude PC`、accept反映、CopyBox/MacroDroid残留なし）。

2次検証（2026-08-27・実HTTP）: ①英語形式 `Chat history in "..."` + `2026.08.27 Thursday` + `8:12 AM` → 新規2件・複数行連結OK
②未知ヘッダ（`[LINE] <チャット名>` だけ）→ ヘッダ行照合で新規1件 ③日付行なし → 「0件」表示・ヘッダ1行目表示・実物が rejected に保存。
AM/PM 換算も一致（08:12 と 20:01 の差が11時間49分）。コミット `fae38db`。検証データはロールバック済み。

## 催促の自動化（2026-08-28・kim の要望「週1回プッシュしてほしい」への回答）

`tools/line-export-reminder.mjs`（rules / PR #89）。**夜間バッチから毎日チェックし、実際に空いたときだけ送る**。
曜日固定にしないのは、毎週やっている人に無意味な通知を送らないため（no-op通知は無視されるようになる）。

- 7〜13日空いた → 通常の催促 / 14日以上 → 「もう取り込めない」と明示した強い催促 / 未取り込み → 手順ページ
- **再送は3日空ける**（同じ状態で毎日鳴らさない）。記録は `~/.claude/line-openchat/reminder-state.json`
- `--dry-run` / `--force` あり

**送信は Discord DM。Web Push は使えない**: claude-mobile に Web Push の仕組み（VAPID / `/api/push/send`）はあるが
**購読ゼロ**で、購読するにはスマホ側で通知許可という手作業が要る。Discord は日次ダイジェストが既に流れている経路で
**追加操作ゼロ**。スマホに通知が届く体験は同じなので Discord を選んだ。
DM は Bot トークン（`~/.claude/orgiast-discord-bot-token.txt`）+ `users/@me/channels` で DM チャンネルを作って送る。
**`User-Agent` ヘッダ必須**（既存の流儀は `DiscordBot (https://orgiast.jp, 1.0)`）。

**検証の作法**: 「送信しました」の出力は届いた証拠にならない。`--force` で実送信し、
**Bot で DM チャンネルを読み返して着信を確認**した（MCP の `read_dm` は user token が要るので使えない）。
テスト送信後は state ファイルを消して実績にカウントしないこと。

**kim への回答**: 共有しても Claude セッションは立ち上がらないし、立てる必要もない。
共有した瞬間に取り込みは完了（画面の「新規N件」＝保存済み）、要約は夜間3:00。セッションは結果を見るときに開くだけ。
催促にセッションを起こすのも不要（スクリプトで足りる＝トークン消費ゼロ / §1.17.1）。

## 残作業

- ✅ **初回投入は完了**。2026-08-27 に `生成AI` **1,489件**、2026-08-28 に `AI研究所` **606件**（計2,095件）。実ファイルは `inbox/processed/` に2つ
- **推奨頻度は週1回**（実測 1日平均99件 → 週約695件）。取り込みは既定 `--days 14` なので**14日を超えると取りこぼす**。
  2週に1回はギリギリ、月1回だと半分以上が「期間外」で捨てられる。
  ただし `ai-news-inject.mjs` が**最新投稿からの経過日数で3/7/14日の段階警告**を出すので、人が頻度を覚える必要はない（PR #87 / main）
- 実データ投入後、要約プロンプトの品質を再調整（1発言が4行に水増しされる傾向。合成1件での過剰チューニングは避けた）
- `line-digest.mjs` は20文字未満かつURL/モデル名を含まない発言を捨てる。エクスポートで一気に大量投入したときの分類バッチ量は未実測

## ADBについて（診断には有効・インフラにはできない）

`adb pair`/`connect` は Tailscale 経由で成立する（`100.77.89.22`）。ポートは起動ごとに変わる。
ただし `adb tcpip 5555` は端末側で維持されず、ワイヤレスデバッグも再起動で切れるため**恒久的な監視経路には使えない**。
**2026-08-27 時点でこのPCに adb は入っていない**（PATH になし）。診断が必要になったら入れ直す。

関連: [[feedback-llm-stub-tests-hide-prompt-defects]] [[feedback-distributed-tooling-silent-noop]] [[project-claude-mobile]]

## 提案の自動消化（2026-09-05 実装・ここが長らく欠けていた）

**症状**: 取り込みと要約は動いていたのに、副産物の提案 `~/.claude/ai-news-proposals.jsonl` が
**47件すべて pending のまま9日間放置**されていた（done/rejected ゼロ）。
原因は status を変える口が `line-digest.mjs --done/--reject` の**人間の手打ちだけ**だったこと
（line-digest.mjs:210）。セッション冒頭の表示が47行に膨れてノイズ化していた。
**「生成する仕組み」を作ったら「消化する仕組み」も同時に作らないと、溜まるだけのゴミ箱になる。**

`tools/ai-news-triage.mjs`（新規）が夜間に自動処理する。nightly-batch.ps1 の line-digest 直後に接続済み。

- 既定は `confidence: high` のみ・1回3件まで（無料枠を食い潰さないため）
- `web-search.mjs` の Gemini検索→Groqフォールバックを **import して再利用**（分岐を再実装しない）
- 安いLLMが `{verdict: confirmed|refuted|unclear, finding, adopt, reason}` を返す
- status: refuted→rejected / confirmed+adopt→done かつ `next-session.md` の残TODOへ起票 /
  **unclear は pending 据え置き**（未検証を根拠に捨てない）。ただし **3回 unclear で rejected**（無限再検証の防止）
- レコードに `verdict, finding, adopt, triagedAt, triageProvider, triageAttempts` を追加。既存フィールドは壊さない
- 実績: 47 pending → 45 pending / done 1 (P-0034) / rejected 1 (P-0018)

**罠**: nightly-batch.ps1 は **BOM 必須**。Codex が追記ブロックを LF で書いたので CRLF に揃えた。
検証用の使い捨て .ps1 を BOM 無しで書いたら PowerShell 5.1 が 932 で読んで**パースエラーになった**
（`'skip:ファイルなぁE` と化けた）＝この罠は実在する。**PowerShell 5.1 に渡す .ps1 は必ず BOM 付き UTF-8 で書く。**

**検証の作法**: 「PowerShell 構文OK」では足りない。**status 行の regex が実際に一致するかを
PowerShell 経由で実行して確かめる**こと（このファイルは過去に日本語ステータスの regex が
文字化けで常に不一致という実害を出している）。実測 `MATCHED=ok:検証1件 done0 rejected1 pending0`。

## 【継続監視】triage が流入に追いついていない（2026-09-08 実測）

導入(9/5)から3日で pending47→53（**増えている**）、done1→8、rejected1→4。65件中**53件(82%)が未検証のまま滞留**。
原因は `ai-news-triage.mjs` の**デフォルトが `--limit 3` かつ `confidence: high` のみ**（18行目付近）。
nightly-batch.ps1 側は limit/confidence を指定せずデフォルト任せなので、毎晩の新規流入（line-digest が
生成する提案数）に対して処理数が3件固定＝**構造的に消化が追いつかない**。「消化する仕組みを作った」だけでは
不十分で、**流入と処理のレートを揃えないと結局溜まるゴミ箱に戻る**。

採用済みの実例はある(=仕組み自体は動く): P-0050/51 が adopt=true で `next-session.md`227-228行目に自動起票済み。
P-0001,3,4,6,10,34も done/confirmed。ただし全体の消化率が低いため実感としては「回っていない」に近い。

**対応済み・main反映済み(2026-09-08)**: `nightly-batch.ps1` の ai-news-triage 呼び出しに
`--limit 60 --confidence high,medium,low` を明示指定。PR #315でマージ済み。kim方針:「コスト削減が目的ではなく
コストパフォーマンスなので」＝Gemini無料枠(5000/日中63しか未使用)・Groqともに余力大きく、コストを理由に
流量を絞る必要はない。1晩で滞留53件を捌ききれる上限にし、以降は夜間inflow(実測4〜5件/晩)だけを毎晩消化。

**寄り道(同日解決)**: PR #315のauto-mergeが、無関係な`tools/cost-improve-loop.test.mjs`の日付依存flaky
(テスト11/32/33が`main()`へ固定時刻`NOW`を渡し忘れ、実日時2026-09-08で48時間鮮度しきい値を超えてstale化)で
ブロックされた。Codexに調査・最小修正を委譲→PR #316（テスト側3箇所に`now: NOW`注入、本体ロジック変更なし、
38/38成功）→マージ済み→PR #315にmainをマージして再送→マージ完了。
**このリポジトリの自動マージは`automerge`ラベル必須**（`.github/workflows/auto-merge.yml`59行目、
fork/draft/非collaborator/危険パス(`*secrets*`/`*.env*`等)は弾く安全弁つき）。CI green だけでは動かず、
ラベルを付け忘れると「eligible=false」で黙ってスキップされ`autoMergeRequest`が`null`のまま気づきにくい。
**罠(自分の失敗)**: 検証目的で共有ワークツリー`Downloads/orgiast-claude-rules`(sync-main、多数の自動化ジョブが
未コミット変更を置きっぱなしにしている共有ツリー)に対し`git stash --include-untracked`を打ってしまい、
他ジョブの未コミット状態を一時的に壊しかけた（stash pop直後は元々staged扱いだった4ファイルがunstagedに
変わっていた→手動で再staged）。**共有ツリーでの検証がしたい時は、別worktreeを切ってそこで完結させる**
（このタスクでは既に`orgiast-rules-nightly-triage`という別worktreeを用意していたのに、それを使わず
sync-mainで確認しようとしたのが原因）。[[feedback_concurrent_sessions_share_worktree]]

## 【2026-10-25】PC版LINEからの自動取り込みに移行＋毎時の死活監視
- kim のスマホからの共有が `ERR_CONNECTION_CLOSED` になった（10/19以降の取り込みなし）。切断そのものは再現できず。並行して見つかった3MBでの500（日付行の正規表現で RangeError）と、未認証時に本文を読まずに303を返す処理を修正し、Cookie を延長（コミット e67c83f）
- **PC版LINEの「トークを保存」はUI操作で自動化できた**（以前の結論「PC版は読めない」はUIAとDBの話で、保存メニューは使える）。PC版の書式: ヘッダなし・日付行 `yyyy.MM.dd 曜日`・**時刻/送信者/本文がスペース区切り**（送信者名にスペースあり）。送信者は既存jsonlの送信者名で最長一致させ、確定できない行は件数だけ数える（unresolvedSender、1回あたり数千件）。重複一致率は89〜100%（コミット 86dbf98）
- タスク `ClaudeMobile-LineDesktopExport`: 毎日02:30、10分以上操作がないときだけ4チャットを保存→取り込み。`ClaudeMobile-LineShareHealth`: 毎時の外形監視。異常時は再起動、それでも駄目なら Discord DM（rules PR #1107）
- **PC版とスマホ版で同じ投稿の送信者名が違う＝オープンチャットの表示名変更**（アルト→蘭方薮医 等）。初回取り込みで456件が二重保存になり除去した（バックアップ `line-openchat/backup-20261025-dupaudit/`）。対策: desktop 取り込みは「chat＋分＋本文(空白除き10文字以上)」がスマホ側にあれば送信者名を無視して重複扱い。短文は送信者込みで照合（コミット 6695018）。全角半角の正規化だけでは防げない
- 自己修復（PR #1123 / claude-mobile 5d22627）: 取り込みタスクは 02:30〜23:30 毎時（当日成功済みチャットは飛ばす）・LINE未起動なら起動。監視は PC経路36h未成功でタスクをキック＋DM、0件/未確定急増で形式変更DM
- 罠: Codex が登録した監視タスクは `claude-mobile\.work\...\monitor\` の**コピーを実行していた**（main 更新が届かない）。`nightly-repo\tools\register-line-share-health.ps1` で再登録し、state に `desktopRecovery` が出ることで新コード稼働を確認した
- 罠: nightly-repo に1時間半以上前の `.git\index.lock` が残り、同期が止まりうる状態だった（git プロセスなしを確認して削除）
- 【2026-10-26】取り込みタスクが30時間起動ゼロ: 原因は RunOnlyIfIdle（Windowsのアイドル判定が成立しない）。外して 20:30 の予定起動を実績で確認（e9db853）。監視に「3時間起動なし→設定修復＋起動＋DM」と**毎日21時台の日次進捗DM**（成功日も送る・Bot ClaudeInboxBridge の kim DM・先頭行「LINE日次進捗 <日付>」）を追加（PR #1155）。初回は 10/26 21:15 に着信を読み返し確認。[[feedback-progress-must-be-pushed-durably]]
- 罠: Codex サンドボックスでは claude-mobile の .git が読み取り専用で、**コミットは別コピーに bundle で残るだけ**。`git fetch <bundle> master:refs/heads/x` → `git reset --mixed x` で本体に取り込む

## 【2026-10-14】4件目の allowlist「レンスペ民の集い」＋カフェ用プロファイル分離

kim の明示指示で `LINE_INGEST_ALLOW_CHATS` に **`レンスペ民の集い`**（レンタルスペース運営者のオープンチャット、212coffee の改善ネタ）を追加（`.env.bak.2026-10-14-allowlist-renspe` が痕跡）。
PC側 `ClaudeMobile-WebServer` タスクを再起動して反映（`.env` だけの変更は build 不要・再起動は必要）。rejected に残っていた実物（8/29〜10/14、2,368行）を `import-line-export.mjs --file --all` で **851件** 取り込み済み。

**ダイジェストは `--profile ai|cafe` で分離**（`tools/line-digest.mjs`、既定 ai）。cafe は `chat === 'レンスペ民の集い'` だけを読み、`~/.claude/cafe-digest.md` / `cafe-proposals.jsonl` / `cafe-topics.jsonl` / `line-openchat/state-cafe.json` に書く。ai は cafe が claim した chat を読まない。
成果物は kim-PC ではなく **カフェ用015 PC（fleet ラベル `cafe015-PC`）の Claude Code** が使う。`tools/cafe-digest-deliver.mjs` が夜間にハッシュ差分があるときだけ fleet-mail note で送る（宛先既定 `cafe015-PC`、状態 `line-openchat/cafe-deliver-state.json`）。
夜間の実行リポは `~/.claude/nightly-repo`（`nightly-bootstrap.ps1` が毎晩 GitHub main を同期）なので、main にマージすれば翌 03:00 から反映される。
