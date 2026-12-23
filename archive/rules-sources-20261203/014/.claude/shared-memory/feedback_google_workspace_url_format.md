---
name: feedback-google-workspace-url-format
description: Google Workspace の URL は /a/orgiast.jp/ を必ず挟む（全プロジェクト共通）。他人渡しも同じ形式
metadata: 
  node_type: memory
  type: feedback
  originSessionId: b9002e93-8c05-4dfc-80d2-b91d84496b79
---

Apps Script / Sheets / Docs / Drive などの Google Workspace URL をユーザー（kim@orgiast.jp 含むあらゆる orgiast.jp メンバー）に提示するときは、必ず **`/a/orgiast.jp/` ドメインパス** を挟む。

**Why:** orgiast.jp メンバーは Chrome デフォルトログインが個人 Gmail のケースが多く、素の `script.google.com/d/...` を貼ると「アクセス権が必要です」画面で詰まる。ドメインパス `/a/orgiast.jp/` を入れると Workspace ドメインを強制するので、誰の orgiast.jp アカウントでも自動で開ける。

**How to apply:**

- 必ず使う形:
  - Apps Script エディタ: `https://script.google.com/a/orgiast.jp/d/{ID}/edit`
  - Apps Script マクロ実行: `https://script.google.com/a/macros/orgiast.jp/d/{ID}/...`
  - Sheets: `https://docs.google.com/a/orgiast.jp/spreadsheets/d/{ID}/edit`
  - Docs: `https://docs.google.com/a/orgiast.jp/document/d/{ID}/edit`
  - Drive **file** (view): `https://drive.google.com/a/orgiast.jp/file/d/{ID}/view`

- **Drive folder URL は `/a/orgiast.jp/` を付けない**: `https://drive.google.com/a/orgiast.jp/drive/folders/{ID}` は **404** を返す。
  - 正しい形: `https://drive.google.com/drive/folders/{ID}` (raw)。フォルダを orgiast.jp ドメイン共有(reader)にしておけば orgiast.jp ログイン中の相手はそのまま開ける
  - 個人 Gmail デフォルトで開いた時に折衝が要る場合は「右上アバターから orgiast.jp に切替」を併記
  - 2026-06-12 ブース制作アプリで判明: `保有機材カタログ画像` フォルダを `/a/orgiast.jp/drive/folders/...` で提示したら 404
  - 2026-07-06 AEO設置キット共有で再発（CLAUDE.md/ONBOARDING の表が folder に /a/ を付ける誤記のまま残っていたのが原因）。実測: folder `/a/.../drive/folders/` = **404**、file `/a/.../file/d/.../view` = 401(=パス有効・認証待ち)、docs `/a/.../document/.../edit` = 401。→ CLAUDE.md と ONBOARDING §1.5 の folder 行を素URLに修正済み。**この memory が正・canonical doc が誤りだった＝実装先行時の doc 事後同期漏れの再発**（[[feedback-retrospective-docs]]）

- **authuser ルール（2026-07-07 訂正）**: `?authuser=kim@orgiast.jp` は **他メンバーに渡すリンクには付けない**（相手が開けない）。だが **drive.google.com の kim 自身向けリンクには必須**（下記 4度目参照）。docs/script は `/a/orgiast.jp/` があるので authuser 不要。console.cloud.google.com は authuser=email が壊れる（index のみ）ので付けない。

- **Google Cloud Console (`console.cloud.google.com`) は別ルール**: `/a/orgiast.jp/` パス非対応。**`?authuser=<email>` は OAuth エラー (`invalid_request, response_type missing`) で確実に壊れる**(authuser は数字 0/1/2... のセッション index のみ受け付ける)。Cloud Console URL を渡すときは:
  - パラメータは付けず素の URL で案内
  - 「右上アバターから対象アカウントに切替」を併記
  - 過去事例 (2026-05-28 aujust-sales-automation): `?authuser=kim@orgiast.jp` を付けた IAM ページ URL を渡して user が OAuth エラー 400 で詰まった

- **`/a/orgiast.jp/` が効かない既知ページ**: Apps Script user settings (`script.google.com/home/usersettings`) は `/a/orgiast.jp/` を入れるとDrive「ファイルを開くことができません」エラー。この種ページは素のURLで案内し、「右上アバターから kim@orgiast.jp に切替」を併記する

- **他人渡しも同じ `/a/orgiast.jp/` 形式**: ドメインベース指定なので相手の orgiast.jp アカウントで自動的に開く。受け手の個別メアドをURLに入れる必要なし。

**全プロジェクト共通ルール**として `~/.claude/CLAUDE.md` に詳細を恒久化済み（2026-05-25 ユーザー指示）。[[feedback-action-url-always]] と併せて運用する。

## 2026-07-06 3度目の再発 — 根本原因は「長時間セッションのコンテキスト陳腐化」

3度目の再発（担当引き継ぎフォルダを `/a/orgiast.jp/drive/folders/` で提示）。調査結果:
- **メモリ（本ファイル）も現在の `~/.claude/CLAUDE.md`（line17-19）も正しい**（folder=素URL、/a/付けると404 と明記）
- しかし **このセッションは 2026-05-13 開始の超長時間セッション**で、コンテキスト先頭にロードされた CLAUDE.md は **2026-07-03 の再編・2026-07-06 の folder修正より前の古い版**。その古い版の表には `Drive folder | .../a/orgiast.jp/drive/folders/{ID}` の誤記が残っていた
- CLAUDE.md は「OVERRIDE / MUST follow exactly」の権威を持つため、私は **コンテキスト先頭の（陳腐化した）CLAUDE.md 表を、正しいメモリより優先**してしまった
- ＝ファイル修正とメモリ修正は正しく行われたが、**既に走っている長時間セッションの読み込み済みコンテキストには届かなかった**

**How to apply（強化）:**
- **Drive folder URL は「既知の罠」として、CLAUDE.md 表よりこのメモリを常に優先**する。folder に `/a/orgiast.jp/` を付けない（404）。これは長時間セッションでコンテキストが古い場合でも守る
- Drive フォルダ URL を出す前に、必ず素URL `drive.google.com/drive/folders/{ID}` 形式か自己チェック
- 残存誤記も掃討: 2026-07-06 に `学会協賛メディア/sync-gas/Setup.gs`（folder_url 生成が実行時404）と `秘書アプリ/README.md` の誤記を素URLに修正

## 2026-07-07 4度目 — 真因は「既定アカウント不一致」。素URL修正では不十分、確定策は `?authuser=kim@orgiast.jp`

過去3回の修正（/a/を外して素URLに）は **/a/由来の404しか潰していなかった**。今回 expo-index-assets フォルダを**素URLで**渡したのに **また404**。徹底調査で真因が二重と判明:
1. `drive.google.com` に `/a/{domain}/` パスは存在しない（`/a/…/drive/folders/` は生404）。
2. **素URLはブラウザ既定アカウントで開く** → kim の Chrome 既定は個人Gmail。kim@orgiast.jp のマイドライブ内（ドメイン未共有）フォルダは、個人アカでは**アクセス権画面すら出ず生404**。「ドメイン共有すれば開ける」前提は未共有フォルダ／個人アカ既定では不成立。

**確定策（これで4度目を最後にする）**:
- **kim 自身に渡す drive.google.com の file/folder URL は必ず `?authuser=kim@orgiast.jp` を付ける**（email でアカウント強制。Cloud Console と違い Drive は email 形式を受け付ける。未ログインなら追加を促すので404にならない）。
- **最も確実なのは URL を使わないこと**: kim=Galaxy(モバイル)は Google ドライブアプリ＋ファイル名。Claude がアップロード済みを取り込む用途は `search_files` 名前検索でリンク不要。
- 反映済: `~/.claude/CLAUDE.md` URL表（file/folder を authuser 形式に）/ ONBOARDING §1.5。canonical doc の「素URLが正」→「authuser必須」に全訂正。
- **配布ドキュメント(ONBOARDING)では authuser に特定個人を固定しない**（全社員に配布されるため kim 固定だと他社員が開けない）→ `?authuser={運用者自身のメール=その環境のuserEmail}` と汎用表記。kim私物の ~/.claude/CLAUDE.md と本memoryは kim@orgiast.jp 固定でよい（本人環境）。2026-07-07 kim の指摘で修正。

## 索引の要約
- Drive?authuser=
