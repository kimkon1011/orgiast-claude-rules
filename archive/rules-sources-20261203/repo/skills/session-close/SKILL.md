---
name: session-close
description: セッションを綺麗に閉じて次に引き継ぐ。「終わりにする」「一旦区切る」「今日はここまで」「セッション閉じる」「次に引き継いで」「クリアする前に」「まとめて終わって」などセッション終了・区切りの合図が来たら必ずこのスキルを使う。目的が完了した最終の応答では、user の合図を待たず・提案も確認もせず、Claude が自分でこのスキルを実行する（2026-11-04 kim 厳命・全PC全アカウント全プロジェクト）。
---

> **自動実行が既定（2026-08-30・2026-11-04 kim 厳命）**: 「/session-close しますか？」という確認や「/session-close をして」という依頼文で終えるのは禁止。目的が完了したら、そのターンのうちに Claude がこの手順を最後まで実行し、「このセッション: /session-close は終わっているので、このセッションを閉じてよい」で終える。Stop hook `next-action-gate` が「/session-close をして…」の終わり方を `SESSION-CLOSE-HANDOFF` で差し戻す。実行して失敗した時だけ、コマンドと終了コードを本文に書き `[SESSION-CLOSE-PENDING-OK: <理由>]` を付ける。
> 自動で閉じないのは、バックグラウンド処理・人の返事・期限待ちが残る時だけ（その時は「まだ閉じない（作業中・YYYY-MM-DD HH:MM まで待つ）」）。
> PC・人・作業を止める・待たせる・使わない判断は、長期的利益を下げていないか点検し、今すぐ進められる作業を先送りしない。

# セッションを綺麗に閉じて次へ引き継ぐ

## 1. 成果を3行で要約

- このセッションで何を変えたかを3行で要約する。
- 出す前の点検（2026-12-02 金さん）: □ 人の手間（確かめて・教えて・送って・探して）が残っていないか。残っていれば自分で片付けてから出す。
- 長い引用やコード本体は載せない。

## 2. 未コミット差分の確認

- `git status --short` を実行する。
- 差分があれば commit → push → PR → **マージ**まで自分で行い、差分を放置して閉じない（2026-08-19 以降は自作PRのマージも Claude が行う。`gh pr checks` が全green・スコープ内・非破壊 を確認してから `gh pr merge --squash --delete-branch`）。

## 2.5 着手印の解放

- `node ~/orgiast-claude-rules/tools/session-claims.mjs --release --self <このセッションのid> --reason closed` を実行する。
- これを忘れると、この目的は最大8時間ほか のセッションから「着手中」に見え続ける（拾えない目的が生まれる）。
- 出力は無い。失敗しても exit 0 なので、成果報告には書かなくてよい。

## 2.6 予定の書き出し（schedule-autopilot）

- このセッションで分かった日付・時刻のある予定（送信・配信・納期・提出・金さんの承認待ち・電話・支払）を、最終まとめに `【予定】YYYY-MM-DD HH:MM｜件名｜種別:送信/承認/納期/やること｜担当:…｜金さん判断:…｜推奨:…｜文面:URL` で1件1行書く（Stop hook が期限台帳へ記録する）。
- 済んだ予定は `node ~/orgiast-claude-rules/tools/schedule-autopilot.mjs done --id <ID>`。詳細 rules/schedule-autopilot.md。

## 3. memory へ永続化

- 次回も効く恒久的な事実だけを `~/.claude/projects/<projectId>/memory/` に書く。
- 既存ファイルを先に探し、重複を作らず更新を優先する。書いたら同時に `MEMORY.md` の索引へ1行追加する。
- 会話固有の一時情報、コード構造、git 履歴が既に記録していることは書かない。

### 学びの台帳（3回ルール）

- 同義の既存feedbackがあれば新規作成せず、`node <repo>/tools/learning-ledger.mjs --bump <file>`を実行する。データ消失・バックアップ不全・セキュリティ・権限事故・誤送信・不可逆操作・金銭損失は`--critical`を付ける。
- bump後に`node <repo>/tools/learning-ledger.mjs --list --queue-out ~/.claude/promotion-queue.md`を1回実行する。
- PROMOTEが1件以上なら、成果報告と`next-session.md`の「未決」へ`PROMOTE 待ち N件（先頭: <name>）`を1行入れる。仕組み化を提案しただけで終わらせず、次セッションの目的候補へ載せる。
- `--list`の`掃除候補`が1件以上、または`自動ロード層`が90%超なら、成果報告に1行入れ、`MEMORY.md`の該当行を削除せず`index/`側へ移す。

### 重要判断の記録

- 後から前提が変わり得る判断（方式選定・外部サービス採用・やらないと決めたこと）をしたら、`protocols/DECISION-TEMPLATE.md`から`decisions/DEC-XXXX.md`を作り、`decisions/README.md`の一覧へ1行足す。
- 単なる実装手順の選択は記録しない。

## 3.5 成功した手作業手順を playbook へ追記

- このセッションで user が実際に操作して成功した手作業手順（アプリの画面操作・設定値・ハマった点）があれば、`~/.claude/playbooks/<アプリ名>.md` に追記する（無ければ作る。ファイル名はアプリの正式名、別名は先頭の `aliases:` 行）。
- 書くのは実測だけ: 成功した手順（番号付き）、画面に出た文言、既定値と変えた値、失敗した手順とその原因、日付と出典セッションID。一般知識で補わない。
- トークン・パスワード等の秘密値は書かない（どの .env のどのキーを参照するかだけ書く）。
- 全PCで共有すべき内容なら、リポジトリの `playbooks/<アプリ名>.md` にも同じ追記をして PR に含める。
- 次回は UserPromptSubmit の playbook-inject hook がアプリ名を見て自動で差し込む。

## 4. マキモノへ出品（再利用できる知見だけ・全自動）

- 判定: このセッションの成果に「他社・他人の環境でも再現できる汎用手順」が含まれるか。
  - 出品する: 新しい仕組みの作り方、hook/skill の型、外部API連携の手順、失敗パターンと回避策
  - 出品しない: 社内データの集計結果、単発の調査、特定顧客の案件対応、既に出品済みの内容
- 重複確認: `node ~/orgiast-claude-rules/tools/makimono-search.mjs "<テーマ>"` で同義の巻物が既にあれば出品しない（既存を更新したい時だけ kim に一言伝える）。
  **search は公開済みしか見ない**ので、審査待ち(pending)の同主題はここには出てこない。そちらは `--submit` 側の重複ガードが止める（下記）。
- MD をスクラッチパッドに書く（リポジトリにはコミットしない）。**一般化が絶対条件**: 社名・顧客名・個人名・メール・スプレッドシートID・Drive URL・webhook・ローカルの絶対パスは
  すべて一般名（`<自社ドメイン>` `<スプレッドシートID>` 等）に置き換え、「AI に読ませればそのまま動く」粒度で書く。
- トークン見積り: `scratchTokens`（ゼロから作らせた場合）と `withMdTokens`（この指示書を読ませた場合）をこのセッションの実績から見積もる。
- 出品（価格は常に 0 = 無料。kim の決定）:

  ```
  node ~/orgiast-claude-rules/tools/makimono-publish.mjs --submit --file <md> \
    --title "..." --summary "..." --category "<カテゴリ>" \
    --scratch-tokens N --with-md-tokens N --price 0
  ```

  - APIキーは初回に自動発行される（人間の作業はゼロ）。カテゴリ一覧は `makimono-search.mjs --categories`。
  - **exit 2 = 送信禁止スキャンに当たった**。一般化して書き直すか、汎用化できない内容なら出品を諦める。
    退避された下書きは `~/.claude/makimono-drafts/` にある。
  - **exit 2 = 審査待ちに近い題名がある**（`審査待ちに近い題名があります（取り下げ経路は無いので出す前に確認してください）` が出る）。出品ログの pending と題名・summary を
    突き合わせて止めている。**同主題なら出品しない**（取り下げ経路が無いので出した後では戻せない）。
    別主題だと確認できた場合だけ同じコマンドに `--force` を足して再実行する（`--force` でも該当一覧は必ず表示される）。`--dry` でも同じ判定が働くので、迷ったら先に `--dry` で当ててよい。
- 出品は必ず審査キュー(pending)に入る。**出品して pending と報告して終わることは禁止**。出品後は必ず `node <repo>/tools/makimono-publish.mjs --check --notify` を実行する。
- 結果は `出品: <title> → pending (sub_xxx) / 未公開の滞留 M件` の形で滞留件数まで報告する。`--stale-days`（既定3日）超過があれば、その件数も kim への報告に1行入れる。
- 出品しなかった場合は「出品対象なし」と1行書く（黙って飛ばさない）。

## 4.5 kim-inbox 未回収の引き継ぎ

`node <repo>/tools/kim-inbox.mjs --status` を実行し、open の ask があれば成果報告と next-session.md の「未決」に `kim-inbox 未回収 N件（先頭: <id> <1行目>）` を1行入れる。**クローズは止めない**。台帳が残り、次セッションの SessionStart hook が再提示する。

## 4.6 条件つき次の手（「AしたらB」）の確認（必須）

待ち事項（「Aが決まったらBをする」「返事が来たら〜」）が1つでもあれば、閉じる前に `node <repo>/tools/followup-ledger.mjs add --id <ID> --task <B> --after "<A>" --then "<B>" --detect <方法> --due <期限>` で条件と次の手を台帳に登録する。依存する行の片方だけを閉じない。もう片方の次の手を確認し、確認済みのときだけ `close-session.mjs --ack-dependent`（complete も同じ）で進む。`close-session.mjs` は `wait-check` で未登録を検知すると exit 3 で止まる。

## 5. 残TODO を列挙

- 「次セッションで最初にやる1件」を先頭にして残TODOを列挙する。
- ブロッカーがあれば理由も添える。

紐付いた案件があれば `node tools/case-handoff.mjs flush <sessionId>` を実行し、全文保存と STATE.md 更新の完了を確認してから閉じる。失敗時はキューを保持し、完了扱いにしない。

## 6. 引き継ぎを `~/.claude/next-session.md` に書き出す

- **画面に出すだけで終わらせない。** kim にコピペさせるのは手作業なので、必ずファイルへ書く。
  次セッションは `/session-start` がこのファイルを読んで再開する（[[session-start]] とペア）。
- 既存の `next-session.md` を先に読み、**まだ着手していない残TODO を消さずに引き継ぐ**（上書きで失わない）。
- `next-session.md` を書き直すときは、本文中の `[FB:` を含む行を**必ず残す**（正規ローテーションによる退避は可。`archive/next-session-feedback.json` が再注入防止の証跡を引き継ぐ）。消してよいのは対応済みでシート側が `done` になったものだけ。不具合要望の自動注入はこの行を「積んだ証跡」にしており、消すと再注入が無限に繰り返される（2026-08-28 実害: `reinjectedCount` が5回まで増加）。
- 過去セッション全文を積み重ねない。書き出し後に `node tools/next-session-rotate.mjs` を実行し、24,000B 以下と退避の read-back を確認する。完了・重複・30日超の項目と元の全文は `~/.claude/archive/next-session-YYYYMM.md` に保全される。容量を超える未完了項目は「継続キュー」リンクから辿れる。残TODOには原因と再開条件を1行で書き、詳細は退避先を参照する。
- 書式（この見出し構成を変えない。`/session-start` が読む）:

```markdown
<!-- NEXT-SESSION v1 -->
<!-- 前セッション: <sessionId> / 更新: <YYYY-MM-DD> / cwd: <作業ディレクトリ> / model: <sonnet|opus> -->

## 次の1目的
<1件のみ。決まっていなければ「未定」>

## 対象
<ファイルパス>

## 完了条件
<検証手段まで含めて>

## 直前セッションの成果（3行）
- …

## 残TODO（次の1件を先頭に）
1. …

## 触る前に読む memory
- [[…]]

## 未決（kim の判断待ち）
- …
```

- `model:`は子セッションをterminal経路で起動する場合だけ`--model`へ変換される。省略時は現状維持、`fable`は指定禁止。

- 書いたら「次のセッションは自動で立ち上がって `/session-start` から始まります」と1行で伝える（手順8 が自動でやる）。

## 7. セッションを一覧から自動で消す（`/clear` は不要）

- hook が出した `[session] このセッションのIDは …` の ID を使い、最後に次のコマンドを実行する。

```bash
node "$HOME/orgiast-claude-rules/tools/close-session.mjs" --session <このセッションのID>
```

- ID が分からない場合だけ引数なしで実行してよいが、並行セッションがある場合は誤退避を防ぐため安全に停止する。
- 45秒ほどで `_deleted-backup/_closed/` へ退避されて一覧から消える。`/clear` は不要。
- 実体は削除せず move するため復元できる。
- 積み残しは `/session-triage` で後から拾える。

### 7.1 終わり方は「誰が・何を・どの順で」を3行で出す（絶対ルール）

「閉じてよい」「完了です」のような**主語のない状態語で終わらせない**。許可は手順ではない。
user には `/session-close` と `/clear` の違いも、タブを閉じる操作が要ることも見えていない。
退避コマンドを**実行する前**に、必ず次の3行を出す（実行後では user はもう次の行動を始めている）。

```
1. 私（Claude）が close-session.mjs --session <id> を実行します（これがこのタブへの最後の送信です）
2. <user 名>さんは、自動で開いた新しいタブで Enter を1回押してください（/session-start が入っています）
3. 続けて、この古いタブを ✕ で閉じてください。**/clear は使わないでください**
```

- 退避前の最後の送信の末尾は「このセッション: /session-close は終わっているので、このセッションを閉じてよい」で終える。「閉じてよい」単独や「このセッション: 閉じてよい」は禁止（2026-10-01 kim 指示: /session-close をこれからするのか、済んで消してよいのか分からない）。

- 最終応答の「この後の自動進行: <内容>」は台帳（`~/.claude/auto-progress-ledger.jsonl`）に記録され、1日2回の巡回で止まっていれば自動再開＋kim-inbox に記録する（ONBOARDING §1.15）。実際に自動で進まないことは書かず「なし」にする。
- **理由を1行添える**: タブが開いている限りプロセスが会話ログを書き戻し、退避したはずのセッションが一覧に復活する（633KB 復活を実測）。だから 1→2→3 の順で、3 の後にこのタブへ話しかけない。
- **`--no-launch`・headless・起動スキップ時は2行目を差し替える**（新タブは開かないので「開きました」と書かない）:
  「新しいタブを開いて `/session-start` と入力してください」。起動結果は `[next-session] …` の行を読んで判定する。
- 退避後は「完了しました」の1行以上を書かない（書き戻しで 7.1 の 3 が無効になる）。
- 判定: **user が次の1アクションで迷ったら、この説明は失敗**とみなす
  （正本 ONBOARDING.md §1.5「次の一手は『誰が・何を・どの順で』書く — 状態語で終わらせない」）。

## 8. 次のセッションは自動で立ち上がる（user に「新しいセッションを開いて」と言わない）

- 手順7 の `close-session.mjs` が、退避したあとに `tools/next-session-launch.mjs` を呼び、
  **いま使っている VSCode の中に Claude Code の新しいタブを開き、入力欄に `/session-start` を入れる**
  （既定は `vscode`。2026-08-30 に kim 指示で反転）。user の手作業は **Enter 1回だけ**。
- 起動先 `target` は3種類: `vscode`（既定）/ `terminal` / `inline`。`inline` は窓もタブも開かず、
  次のセッション用の予約だけを置く。user が現在の画面で `/clear` を1回実行すると、同期 SessionStart hook が
  引き継ぎ context を注入し、新しいセッションが自分から `/session-start` を実行する。
- `inline` でも `/clear` の1打鍵は残る。外部から `/clear` を発火させる公式手段はなく、SessionEnd hook の
  出力も新規会話の開始には使えないため、この操作を「完全自動」と偽って報告しない。
- **ターミナル経路（wt.exe で別ウィンドウの CLI セッション）は既定で使わない**。argv 起動なので
  プロンプトまで自動送信できる利点はあるが、**VSCode 側で作業中のセッションと並走してぶつかる**
  （kim 実害・2026-08-30「session-start がターミナルのセッションと並行でぶつかってばかり」）。
  ターミナルで開きたい時だけ `--target terminal` / `ORGIAST_NEXT_SESSION_TARGET=terminal`。
  VSCode CLI (`code.cmd`) が無い機体でもターミナルへは自動フォールバックせず、安全にスキップする。
- VSCode 経路が Enter 1回を残すのは拡張側の仕様（2.1.251 実体は `setInputText` のみで送信しない）。
  `code` CLI に `--command` は無く、Enter の代打ち（SendKeys）は前面が別アプリだと誤爆するので採らない。
- 起動先の作業ディレクトリは `~/.claude/next-session.md` の `cwd:` コメント →
  `~/.claude/current-session.json` の cwd → リポジトリルート の順で決まる。だから**手順6 を先に書くこと**。
- CLI の trust ダイアログ（「このフォルダを信頼しますか」）は**起動前に自動で事前登録する**ので出ない
  （`~/.claude.json` の `projects[<cwd>].hasTrustDialogAccepted` を両表記で立てる。2026-08-30 に kim が
  「この件は今後自動で押してほしい」と明示の恒久承認を出した → [[feedback_auto_accept_local_consent_dialogs]]）。
  対象は**起動する cwd だけ**。止めたい時は `ORGIAST_NO_AUTO_TRUST=1`。
  なお `~/.claude.json` が読めなかった時は**触らない**（`{}` を土台に書き戻すと設定ごと消えるため）。
  この緩和は kim 自身のPCのローカル同意に限る。外部サービスの OAuth・支払い・共有範囲変更・他アカウントの
  安全機構解除は**引き続き人が判断する**。
- 抑止したい時（無人実行・連続クローズ）:
  - `node tools/close-session.mjs --session <id> --no-launch` … 起動しない
  - `CLAUDE_HEADLESS` / `CI` が立っている環境では自動で起動しない（夜間 auto-session でウィンドウを開かない）
  - 直近120秒に起動済みなら二重起動しない（`--force-launch` で無視できる）
  - 恒久的に止めるなら `~/.claude/next-session-launch.json` に `{"enabled": false}`
- target の変更・確認は `next-session-launch.mjs --set-target <vscode|vscode-ext|terminal|inline|headless>` / `--show-target`。
  旧手順との互換用に `--set-mode` / `--show-mode` も受けるが、新しい文書では使わない。
- 起動結果は `[next-session] VSCode に新しいタブを開きました…`（ターミナル経路なら `新しいセッションを起動しました: <cwd>`） / `[next-session] スキップ: <理由>` で出る。
- **`spawn cmd.exe ENOENT` は cmd.exe の問題ではない（2026-09-25 実測で確定）**。Node は
  `options.cwd` が存在しない時も同じ ENOENT（`error.path='cmd.exe'`）を返す。素の `cmd.exe` は
  実在 cwd で exit 0 になる。だから **まず cwd を疑い、`--cwd` が不在なら
  `[next-session] スキップ: --cwd が指すフォルダが存在しません: <path>` が出る**（PR #553 で対応済み）。
- 退避（下記）を実行してよいのは **cwd が実在するのに spawn が ENOENT/spawn で落ちた時だけ**。
  cwd 不在の時に code.cmd を直叩きすると **cwd を失ったまま別フォルダでセッションが開く**二次被害になる。
  その場合は user に手作業を頼まず、`--cwd` を正しい実在パスにして1回やり直す（`--force-launch`）。
- cwd 実在時の退避: `[next-session] PowerShell 退避: & "…" --open-url "vscode://…"` のコマンド部分を
  **Claude が PowerShell tool でそのまま実行**する（2026-09-17 実測 exit 0。入力欄に `/session-start` が入る）。
  成功後は「タブが開いたので Enter 1回で始まります」とだけ伝える。
  PowerShell tool でも失敗した時だけ、user に「新しいタブで `/session-start`」と伝える。ターミナル経路や headless では、対話セッションの Bash tool 固有制約を受けないためこの退避は不要。

## 注意

- セッションファイル・Drive のファイルは絶対に削除しない（過去版が必要 / kim 厳命）。
- memory 書き込み前に必ず既存を検索し、重複を防ぐ。
- コスト実績を見たい時は `node ~/orgiast-claude-rules/tools/cost-work-loop.mjs`。

公開鍵配布後は next-session.md.lock が併置される。
平文が無い場合は `node tools/knowledge-lock.mjs open ~/.claude/next-session.md.lock` で読む（契約アカウントは自動、契約外は kim 承認）。
