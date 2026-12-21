---
name: project-minna-nenkin-sniper
description: みんなの年金 先着ファンドの自動申込ツール（Playwright・kim がリスク承知で指示・DRY_RUN既定ON）
metadata: 
  node_type: memory
  type: project
  originSessionId: 24529d44-6d62-4b9d-afc5-285e34378157
  modified: 2026-09-03T11:13:35.940Z
---

みんなの年金（不動産CF）の**先着順**ファンドを、募集開始時刻に自動で申し込むツール。kim 本人アカウント・個人利用。[[project-minna-nenkin-alert]] の通知系とは別物（あちらは規約セーフな通知だけ、こちらが実申込）。

**場所**: `c:\Users\uers\Downloads\minna-nenkin-sniper\`（ローカル git、リモート無し）

**規約リスクは kim が承知の上で指示**（2026-09-03）。同サイト利用規約3.禁止事項に「スクレイピング行為及びクローリング行為」が**明文で**あることを説明し、アカウント停止＝運用中ファンド(177〜188号)ごと失うリスクも提示したうえで「作る（リスクを承知で）」を kim が選択。[[project-yahoo-auction-sniper]] と同じ設計流儀で構築（同ツールは「規約グレー」扱いで既に本番稼働中）。

**構成**（yahoo-auction-sniper の踏襲）: Node ESM + Playwright persistent context（`user-data/`）。`login.mjs`(kim が画面で1回手入力→セッション永続。**パスワードはコード・設定に一切持たない**) / `session-check.mjs` / `add.mjs`(予約登録) / `list.mjs` / `remove.mjs` / `sniper.mjs`(本体) / `watcher.mjs`(常駐・T-180秒で子プロセス起動) / `inspect.mjs`(セレクタ校正) / `run-watcher.cmd` / `startup-launcher.cmd`。

**安全ガード（実測で動作確認済み）**:
- `DRY_RUN` 既定 **true**（最終確定ボタンの直前で停止しスクショ＋通知）。本番化は `run-watcher.cmd` の `set DRY_RUN=false`
- **二重申込防止**: `status !== 'pending'` ならブラウザを起動する前に即終了
- **金額ガード2段**（入力画面・確認画面の両方）: 本文から `([0-9][0-9,]*)円` を全抽出し最大値が job上限 or `ABSOLUTE_MAX_YEN`(既定100万) を超えたら中断
- **口数の読み戻し assert**: `fill` 後に `inputValue()` が指定値と一致しなければ中断
- 登録時に `units × UNIT_YEN_HINT(10万) > maxYen` と絶対上限超を**拒否**
- ポーリング上限 `POLL_MAX_ATTEMPTS=90` / `POLL_MS>=800ms` / `FLOW_TIMEOUT_MS=60s`（無人暴走→アカウント凍結の予防・§2.8.2）
- **検知回避は意図的に未実装**（UA偽装/プロキシ/CAPTCHA突破なし。yahoo版にあったブラウザ引数も持ち込まない）
- 判断できないチェック項目が残る場合は誤同意を避けて `pending-manual` で中断＋通知
- **二重起動ロック**（2026-09-06 追加）: `lib.mjs` の `acquireLock(name)` が PID 入りロックファイルを `artifacts/<name>.lock` に作る。死んだ PID の残骸は自動回収、`release` は自分の PID を確認してから削除。`watcher` は単一インスタンス（2本目は静かに exit 0・通知しない）、`sniper` は job 単位でブラウザ起動より前に取得。**これが無いと、kim がデスクトップのショートカットを2回押した時に watcher が2本立ち、`status!=='pending'` チェックは申込後にしか書かないので両方が pending を見て 3口×2=6口60万円を申し込む**

**統合テスト済み（監督が独立実行して 6/6 PASS・2026-09-03）**: `npm test` でローカルの偽サイト(`test/fake-site.mjs`, BASE=127.0.0.1)を立て、watcher→sniper の全経路を実走させる。検証内容は ①正常系（**`SUBMITTED units=3` の実送信を assert**＝fill が効いていることまで見る） ②DRY_RUN で送信しない ③金額ガードで中断 ④募集開始前に「お申込みの流れ」を踏まない ⑤セッション切れ検出 ⑥watcher が時刻どおり子プロセスを起こす ⑦watcher の二重起動防止 ⑧sniper の同一job二重起動防止（`SUBMITTED` の出現回数が**ちょうど1回**であることを回数で assert）⑨死んだロックの回収。本番 jobs.json を壊さないことも毎回 assert。**minna-nenkin.com には一切アクセスしない**。

**最大の未知**: 未ログインでは**申込フローの実DOMを一度も見ていない**。セレクタは全て候補配列で `config.mjs` の `SELECTORS` に集約済み。`申込` の単純テキスト一致は「お申込みの流れ」ナビリンクに誤ヒットするため `applyCtaExclude`(流れ/手順/方法…) と `applyCtaHrefHints`(apply/entry/order…) で防いでいる。**kim のログイン後に `npm run inspect` で実DOMを取って校正するのが次の一手**。

**kim の残作業は1つだけ**: デスクトップの **`① みんなの年金ログイン`** をダブルクリック（`login-launcher.cmd` → `login.mjs` で本人がID/パスワード入力 → **成功すると watcher も自動で最小化起動する**）。フォルダを開かせる/cmdを打たせる手順は §1.1.2 違反なので二度と書かない（[[feedback-handoff-must-be-one-click]]）。

**Discord 通知は稼働中**（2026-09-06）: 新 webhook を `secrets.cmd`（git管理外、両 sniper 共通の方式）に置き、`run-watcher.cmd` は `call secrets.cmd` で読む。実送信して #claude-code に着弾確認済み。旧 webhook 1508767136301191329 は失効（HTTP 404）していてヤフオク側の通知も死んでいたが、同時に復旧した。

**未完/次**: ①188号=2026/9/7 19:00 が `jobs.json` に pending 登録済み（**3口・上限30万円**、kim 指定 2026-09-03）。`run-watcher.cmd` は **DRY_RUN=false（本番）** に切替済み（kim 承認） ④PCスリープ中は動かない運用注意。

## 2026-10-01 実測: watcher は起動したがログインが無く、1件も申し込めていない
- `jobs.json` の mn-188 は `status: late` / `result: 募集開始から5分以上経過`（2026-10-01 20:28 に watcher が拾って確定）。**自動申込の実績は通算0件**。
- `session-check.mjs` は今も **セッション無効**。`login-launcher.cmd` は作ったが kim が実行していないため、次のファンドでも `session-expired` で止まる。
- **前提が崩れた重要な実測**: 188号は「先着順」でも**瞬殺されなかった**。募集総額 3億2,750万円に対し、9/7 19:00 開始 → 9/16 時点で残り36%、10/1 時点でも募集中。一方 187号（1,740万円）は即日完売。**瞬殺されるかは募集総額で決まる**ので、自動申込が要るのは小型ファンドだけ。9/7 を取り逃しても機会損失は実質ゼロだった。
- kim は 2026-09-18 に「当初のまま全部自動で続ける」を選択済み（規約リスク承知）。ただし上記のとおり費用対効果は当初想定より低い。

**未接続の穴（次の実装課題）**: GAS（メール検知→カレンダー/Discord通知）と sniper（自動申込）が**繋がっていない**。189号の予告メールが来ても `jobs.json` に予約が自動登録されないので、現状では自動申込は発火しない。PC 側から Gmail を読む経路（DWD サービスアカウント鍵）も **このPCには存在しない**ことを `.claude` / `orgiast-claude-rules` 走査で確認済み（0件）。橋渡しの設計が要る。
