---
name: project_feedback_widget_standard_package
description: 全社標準「アプリ内 不具合・要望フォーム」パッケージ(orgiast-claude-rules/packages/feedback-widget)。全アプリに1コマンド導入
metadata: 
  node_type: memory
  type: project
  originSessionId: 94c245f3-00fc-4e4b-be3a-c3122ccf5d2f
  modified: 2026-08-28T04:52:17.720Z
---

社内 Web アプリ全部に「不具合・要望」投稿窓口を標準搭載するためのドロップインパッケージ（2026-08-18 kim依頼で aujust 実装を標準化）。

## 置き場所と導入
- 正本: `orgiast-claude-rules/packages/feedback-widget/`（**public リポジトリ**。内部コードや秘匿値を置かない）。
- 1行導入（アプリのリポジトリ直下・SHA固定しない）:
  `node -e "fetch('https://raw.githubusercontent.com/kimkon1011/orgiast-claude-rules/main/packages/feedback-widget/install.mjs?cb='+Date.now()).then(r=>r.text()).then(t=>require('fs').writeFileSync('install-feedback.mjs',t))" && node install-feedback.mjs --app-name "<アプリ名>"`
- 検証: `verify.mjs --url <本番URL> --target <repo>`（実投稿→read-back→テスト行をrejectedに更新、削除はしない）。
- ONBOARDING §2.11 に全社標準として明文化済み。

## 設計の要点（aujust 版からの変更）
- **npm 依存ゼロ**: `@supabase/supabase-js` を使わず Supabase REST/Storage/Auth を fetch 直叩き。
- **Tailwind/shadcn 非依存**: Widget は inline style で自己完結（どのアプリでも見た目が壊れない）。
- **Server Action 非依存**: 投稿は `POST /api/feedback`、管理更新は `POST /api/feedback/update` の Route Handler。
- **3モード**: Supabase env があれば DB 保存、無ければ Discord 通知のみで動く（`both` が既定）。Discord は Bot token → webhook の順にフォールバック。
- チャンネル ID は public リポに書かず `--discord-channel` か `DISCORD_FEEDBACK_CHANNEL_ID` から取る（aujust 側はコード定数のまま）。
- テンプレートは常に `.ts/.tsx` を出力する。非TSリポジトリでも Next.js が初回 dev/build で TypeScript を自動セットアップする。

## 公開サイト（ログイン不要）への設置
マキモノ https://makimono-md.vercel.app のような未認証サイトにも置けるよう、**常時有効**の濫用対策を内蔵（2026-08-19）:
見えない `company` 欄（bot は成功を装って破棄）／IP 単位 10分5件のレート制限（`FEEDBACK_RATE_LIMIT`・`FEEDBACK_RATE_WINDOW_MIN` で変更）／title 200字・body 4000字で切り詰め。
サーバーレスでは実行インスタンス単位の計数なので厳密ではない（厳密に止めるなら Cloudflare 等を前段に）。未認証だと提出者は null になるため `/feedback` では画面パスと本文で判断する。

## マキモノ(公開・Supabase未使用)導入で判明した実害と対処（2026-08-19）
- **Discordのみモードでスクショが黙って捨てられていた**（フォームは添付欄を出すのに `uploadImage` は Supabase 設定時しか呼ばれない）→ 画像を Discord へ **multipart で直接添付**するよう修正。添付付きが弾かれたら本文だけ再送。
- **`--no-admin-page` でも通知に「管理画面: /feedback」**が入り 404 に誘導していた → `ADMIN_PAGE` をインストーラのトークン置換で埋め、無い構成では提出元URLを出す。
- `scripts/list-feedback.mjs` は Supabase 未設定なら例外でなく空配列＋案内で正常終了。
- **通知先の配り方**: bot token を他PCへ配らず、こちらの bot 権限で **チャンネル webhook を API 作成**（`makimono-feedback` / #オージャスト社員 guild 715211007307284530）し、**keyserve の追加配布枠 `ORGIAST_KEYS_JSON_EXTRA`** に載せて配布（`~/.claude/makimono-feedback.env`）。kim の手作業ゼロ。`ORGIAST_KEYS_JSON` は暗号化 env で読み戻せないため EXTRA を新設して既存配布を壊さずキーを増やせるようにした。

## 実装・検証で判明した罠（再発防止）
- **React の `event.currentTarget` は await をまたぐと null**。送信成功後に `.reset()` を呼ぶと TypeError → catch に落ちて「成功したのに失敗表示」になる。ハンドラ冒頭で form を捕捉する。
- **Supabase auth cookie は `sb-<ref>-auth-token.0/.1` に分割される**（Google OAuth時に頻発）。連結してからパースしないと提出者が常に不明。
- **tsconfig のコメント除去正規表現 `/\/\*[\s\S]*?\*\//` は `include` の `"**/*.ts"` を食って JSON を壊す** → alias 検出が誤動作。テキスト照合で判定する。
- **正規表現で TS の型を剥がして .js を出す変換は成立しない**（`response: Response` や `url: string` を取りこぼし、構文エラーのファイルを書く）。常に TS を出す方が安全。
- **Next.js 16 の dev サーバは `127.0.0.1` 由来のリクエストで `/_next/*` を 403** にする（cross-origin 扱い）。Playwright 検証は `localhost` で叩く。
- **raw.githubusercontent.com は 503 を返すことがある**。単体 install.mjs はテンプレを raw から取るため、リトライ＋「全件取得してから書き込む」設計にしないと中途半端な導入状態が残る。
- **モック検証はモックのプロセス内状態が前テストのデータを保持する**（ログファイルを消しても消えない）。各スイートは自分の投稿を title で選別する（先頭 find は誤判定を生む）。
- **`open(p,'w').write(open(p).read()...)` は書き込み用 open が先に評価されてファイルを空にする**。memory 等の編集は読み→加工→書きを別ステップにする。

## 購買部管理アプリ導入で判明したインストーラの欠陥（2026-08-28・**PR #97 で修正済み・main 反映確認済み**）

- **レイアウト注入が壊れた JSX を書き出していた**。`</body>` を持たないレイアウト（route group 配下は通常そう）では `);` の直前に挿入するため、`</div>` の後ろに `<FeedbackWidget />` が並ぶ**兄弟要素2個の構文エラー**になった。→ 位置を推測せず pending に積むよう修正。
- **注入先の選び方が逆だった**。route group 配下の最も深いレイアウトを優先していたので `app/(admin)/layout.tsx` が選ばれ、**管理者にしかフォームが出ない**（報告者は一般メンバーなので目的を果たさない）。→ `children` を持つルート `app/layout.tsx` を最優先に修正。
- `flags: 4`(SUPPRESS_EMBEDS) を `templates/api-route.ts` に反映（旧 TODO を解消）。
- **strict な tsconfig（`noUncheckedIndexedAccess`）で型エラー**になっていた `forwarded.split(",")[0]` / `match[1]` に undefined ガードを追加。
- **提出者の解決は Supabase Auth 前提のまま**（テンプレートは変更していない）。NextAuth など別の認証を使うアプリでは常に「不明」になるので、**導入時にそのアプリのセッションから取り直す**（購買部アプリは `lib/auth/session.getSession` を使うよう手で差し替えた）。
- 検証はフィクスチャ2種（ルートレイアウト有り／route group のみ）でインストーラを実行し、注入先・非注入・pending 文言を確認する。Codex の自己申告だけで通さない。

## 導入状況・改善TODO（2026-08-20 時点）
- **マキモノ(makimono-md.vercel.app) 稼働開始**: Supabase 無しの Discord 通知のみ構成で本番投入。通知先 `#オージャスト社員`(1382597595070726205)。`/feedback` は 404・`GET /api/feedback` は 405（管理画面非公開・POST専用）。着弾は Discord の実データを読んで確認済み（bot `makimono-feedback`、本文に提出元の絶対URL）。
- **要改善: webhook payload に `flags: 4`(SUPPRESS_EMBEDS) を入れる**。本文の提出元URLで Discord が自動リンクプレビュー(OG画像込み)を展開し、報告が増えるとチャンネルが流れる。URLは残す方針なので抑制フラグで対処する。配布テンプレ(`templates/api-route.ts`)に入れて全アプリへ配る。
- **未検証**: スクショ添付は multipart 実装をローカル実測で確認済みだが、**本番経路で `attachments` に入った実例がまだ無い**（本番着弾2件はどちらも添付なし）。本番で1件スクショ付き投稿して確認する。
- **installer の罠**: `--force` 再実行で `*_app_feedback.sql` が同一内容で番号違いに増殖していた（2026-08-19 修正済み。既存があれば再利用する）。`put()` も同一内容なら書かない。
- **導入先PCの前提**: 対象アプリの env からチャンネルIDを読むので、`~/.claude/makimono-feedback.env` 等が未受領のPCでは `--discord-channel` を明示しないと焼き込み値が空になる。

関連: [[project_aujust_feedback_intake]]（aujust の元実装・運用フロー）、[[project_makimono_sns]]、[[feedback_distributed_script_cache_and_versioning]]、[[project_orgiast_onboarding_guide]]。

## 索引の要約
- 1行導入、§2.11
