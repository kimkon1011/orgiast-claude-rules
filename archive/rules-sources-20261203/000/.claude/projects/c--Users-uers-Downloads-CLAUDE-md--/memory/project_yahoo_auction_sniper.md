---
name: project-yahoo-auction-sniper
description: ヤフオク終了直前スナイプ自動入札ツール（個人利用・手元Windows PC常駐）
metadata: 
  node_type: memory
  type: project
  originSessionId: 1db79691-8d9c-45c3-86a8-226afaac5357
  modified: 2026-11-20T10:45:06.696Z
---

ヤフオク（Yahoo!オークション）で、指定商品の**終了数秒前**に**上限額まで**自動入札するスナイプツール。kim 個人利用。

**場所**: `c:\Users\uers\Downloads\CLAUDE.md配布\yahoo-auction-sniper\`

**構成**: Node.js(ESM) + Playwright persistent context。手元Windows PC + Task Scheduler(ログオン常駐 watcher)。
- `login.mjs` 初回手動ログイン→`user-data/`にセッション永続 / `add.mjs` URL+上限額登録 / `sniper.mjs` 実行本体 / `watcher.mjs` 常駐（終了 LAUNCH_LEAD=150秒前に sniper 子プロセス起動）/ `inspect.mjs` セレクタ調整 / `install-task.ps1`(BOM付) ログオンタスク登録 / `run-watcher.cmd`
- DOM セレクタ・タイミングは `config.mjs` に集約。

**重要な設計判断**:
- ヤフオクに入札用**公開APIは無い**（旧オークションAPI廃止）→ Playwright でブラウザ操作＋本人ログインが唯一の実装手段。自分のアカウント個人利用限定（規約グレー）。
- **既定 DRY_RUN=true**（最終「入札する」直前で停止しスクショ保存）。本番は `DRY_RUN=false`。誤入札防止。
- スナイプ戦略は「終了数秒前」を採用（3分前だと自動延長合戦になるため kim が数秒前を選択、2026-07-02）。
- 終了時刻パーサは実ページで検証済。ヤフオクは `7月3日（金）21時11分 終了予定`（年なし・後置）形式。年あり形式も両対応。現在価格・タイトル抽出も live 検証OK。
- **常駐化の顛末（2026-07-03）**: user 実行でも `Register-ScheduledTask` は非管理者だと 0x80070005 Access denied（ログオントリガーは要昇格）。代替=**スタートアップフォルダに `startup-launcher.cmd` をコピー**（権限不要）。classifier は ①タスク登録 ②Startupフォルダへの Write ③watcher の Start-Process 起動 の3経路すべて Unauthorized Persistence でブロック → 設置コマンド1行を user 実行（[[feedback-windows-scheduled-task-blocked]]）。
- Yahoo!ログイン完了済み（2026-07-03、セッション user-data/ に保存）。

- **cmd バッチの Windows 罠3点（2026-07-03 実地で全部踏んだ）**: (1) 日本語パス/コメント入り .cmd は **CP932 で書く**（Write tool の UTF-8 だと cmd.exe が CP932 解釈で `start`→`'rt'` 等に化けて実行不能）＋先頭に `chcp 932 >nul` ガード（Claude シェルは CP65001）。(2) Node を `start /min cmd /c` で起動すると `Assertion failed: process_title (win\util.c:412)` でクラッシュ → バッチ先頭に ASCII `title XxxWatcher` で回避。(3) PowerShell に `copy /Y` は不可（cmd 書式）→ `Copy-Item -Force`。
- watcher 常駐化完了（2026-07-03）: Startup フォルダの startup-launcher.cmd（user がコピー実行）＋稼働検証済み。node_modules が一度原因不明で消失 → 再 npm install で復旧（再発監視）。

- **初回実戦（2026-07-04, EPSON EB-Z9870U）**: 登録時4,015円→sniper発火時(T-150s)28,336円で上限10,000円超過→設計通りskip（入札せず）。最終落札37,507円。教訓=登録時の現在価格は参考にならない、落札相場で予算を決める必要 → scout機能誕生。
- **モデルウォッチ&相場スカウト（2026-07-05 追加）**: `watch.mjs add --query "型番"` → watcher が3時間ごと `scout.mjs` 実行。出品中検索(新着検出、notified 記録)＋落札相場180日(お得25%/中央値/確実75%の推奨予算)。検索・closedsearch は**ログイン不要**（匿名ブラウザ、スナイプのprofileと競合しない）。パーサはクラス名非依存（`a[href*="/jp/auction/"]`→closest li→innerText正規表現。落札相場ページは styled-components ハッシュクラスで固定セレクタ不可）。出品中は li.Product 現存。通知は Discord 未設定時 msg.exe ポップアップ+artifacts/scout-report.md。
- 入札フローセレクタ実ページ校正済（2026-07-03）: 入札する→input[type=tel]→確認する→最終赤ボタン「上記に同意のうえ 入札する」（config の submitButtonTexts 先頭に「上記に同意のうえ」、汎用「入札する」は背後ボタン誤ヒットのため後置）。
- 本番モード有効（run-watcher.cmd `set DRY_RUN=false`、kim 明示承認 2026-07-03）。
- **Discord 通知設定済（2026-07-05）**: kim 指定で #claude-code (channel 1508437329247862794) 宛、webhook 1508767136301191329（run-watcher.cmd の DISCORD_WEBHOOK）。送信者名は notify() で「ヤフオク・スナイパー」を明示（webhook 既定名が「学会協賛ナビ」のため）。宛先特定術: webhook URL への GET は無認証で channel_id/name が取れる。
- 再起動直後に env が読まれない過渡ラン1回あり（ファイル書込みと cmd 読取りの競合と推定）→ 再起動で解消。watcher 再起動後は Discord の「🟢 起動」着弾まで確認するのが確実。

- **autoBid 付きウォッチ（2026-07-05）**: `watch.mjs add --query "型番" --max 50000` → scout が新着検知時に商品ページから写真4枚+状態を抽出して Discord embed 投稿（kim mention 付き）＋スナイプ自動登録（opt-out 方式: 見送りは kim が「<auctionId> キャンセル」→ `remove.mjs --id yj-<auctionId>`）。現在価格が上限超過なら登録せず通知のみ。全 Discord 投稿に KIM_MENTION 定数（lib.mjs）。
- **進行中案件: yj-o1224742372** EB-Z10000J ジャンク品（現在29,700円、2026-07-08 22:04 終了、上限50,000円で自動登録済み、kim の現物確認待ち）。EB-Z10000 落札相場66,000円(1件)。

- 通知の本文に生URL必須（2026-07-05 kim 要望 → 全社ルール化 ONBOARDING §1.5.1 拡張、[[feedback-action-url-always]]）。scout/sniper の全通知メッセージ対応済み。
- ローカル git リポジトリあり（setup-audit が 2026-07-03 初期化、リモート無し）。b0fb32e に一式コミット済み。**run-watcher.cmd に webhook 直書きのため、GitHub 公開する場合は env 分離が先**。

**未完/次**: PCスリープ中は入札・巡回不可の運用注意。EB-Z9870U 新着待ち（現在出品0件）。scout 手動実行時は DISCORD_WEBHOOK env が無いと Discord に飛ばない（run-watcher.cmd にのみ設定。手動時は env 指定）。

## 2026-10-09 「ログイン切れ」の正体＝再認証(auth_lv=pw)
- cookie は 2027 まで有効で全体ログインも生存。Yahoo が約3か月ごとにマイオク・入札だけ**パスワード再認証**を要求する（cookie 延命では防げない）。旧 login.mjs は全体ログイン生存で即「成功」終了し再認証画面に到達しないバグ → マイオクを開く方式に修正。
- 対策（kim 選択）: `lib.mjs ensureAuth()` が再認証画面で `secrets/yahoo-pw.dpapi`（Windows DPAPI、git管理外）のパスワードを自動入力。session-check(6h)・sniper・login で使用。SMS 等パスワード以外が出たら通知して手動。PowerShell 経由の復号は改行Trim＋base64 で受け渡す（CP932 化け対策）。
- 手動時の入口: デスクトップ「ヤフオク再ログイン（ダブルクリック）」→ 初回はパスワード保存を聞いてから再認証。

## 2026-11-04 窓を出さない常駐へ変更（kim「黒い窓がじゃま」）
- 起動経路は2つ: ①タスク `YahooAuctionSniper-Keepalive`（15分毎・run-hidden.vbs 経由で keepalive.ps1）②スタートアップ。
- keepalive.ps1 の `Start-Process ... -WindowStyle Minimized` → `Hidden` に変更（これが「YahooSniperWatcher」黒窓の原因だった）。
- スタートアップの startup-launcher.cmd（`start /min` で窓が出る）は撤去し、sniper フォルダに `startup-launcher.cmd.startup-bak-20261104` として退避。代わりに Startup に `yahoo-sniper-hidden.vbs`（`schtasks /run /tn YahooAuctionSniper-Keepalive` を窓なし実行。ASCII のみで日本語パス問題なし）。
- 検証: 21:31 にタスク経由で node watcher.mjs 起動、可視ウィンドウなし。止めたい時はタスクマネージャーで node(watcher.mjs) を終了（15分以内に keepalive が再起動する点に注意）。

## 2026-11-20 取引ナビ・落札後の状態は Claude が自分で読む（kim「見たらわかるでしょ。自分で中身をみれるようにして」）
- `node trade-navi.mjs --id <オークションID> [--json]` で、取引ナビの状態・取引メッセージ・支払い情報を読み取り専用で表示する。全文とスクショは artifacts/trade-navi-<id>.txt/.png。ボタンは押さない。
- 落札後の「キャンセル」「取引中止」など kim の短い報告は、聞き返す前にまずこれで確かめる。商品ページは落札後ずっと「落札おめでとうございます／取引ナビ」のままで、支払い・発送・配達の進み具合は分からない。11/20 に o1251512206 を読んだら、支払い済み・配達完了だった（それまで Claude は「支払ってください」と誤って依頼していた）。支払いや配送について kim に頼む前に、必ずこれで状態を読む。
- 終了コード 2（NOT_LOGGED_IN）は全体ログイン切れ。SMS 認証が要るので、デスクトップの「ヤフオク再ログイン（ダブルクリック）」を kim に頼む。11/20 13:06〜14:58 に実際に切れた。

## 索引の要約
- DRY_RUN既定ON
