---
name: project-visionwatch-lp
description: VISIONWATCH LP(ビル映像制作・サイネージ管理・リモート監視、本番稼働中)。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 5dbea493-1278-484c-a7d6-c0c19e7116dd
  modified: 2026-08-06T03:51:42.189Z
---

# VISIONWATCH LP（本番稼働中）

https://visionwatch-lp.vercel.app 。GitHub `kimkon1011/visionwatch-lp`（private）。ローカル `Downloads/CLAUDE.md配布/visionwatch-lp/`。Next.js 16 + React 19 + Tailwind v4。2026-08-05 kim依頼で新規構築。[[project-godo-setsumeikai-lp]] と全く同じ型（構造をそのまま複製・流用）。

## 何のためのLPか

ビル名・エントランス映像の企画制作 + デジタルサイネージ運用代行 + **リモート監視による障害即時対応**（kimが明示的に要望した差別化要素）を、ビルオーナー・管理会社向けにワンストップで売るLP。運営元=株式会社オージャスト。過去実績(2016年〜、T3BAKUROMACHI/T3心斎橋/南船場)の実写真6枚を掲載。ブランド名「VISIONWATCH」はkimが命名を委任したためClaudeが決定（変更可）。

## 問い合わせ導線 = aujust-sales-automation に直結（godo-setsumeikaiと同一webhook）

- フォーム送信: `app/api/inquiry/route.ts` → `POST https://aujust-sales-automation.vercel.app/api/webhooks/quote-request`（既存webhook、`X-Webhook-Secret`ヘッダ、secretはgodo-setsumeikaiと共有）。`source: "VISIONWATCH LP"` を明示送信。
- LINE導線: 会社公式LINE `https://lin.ee/ccRONVc`（既存、aujust-sales-automationのLINE webhookで自動取込済み、新規LINE OA作成は不要だった）。
- 実機テスト: フォームAPI直POST + Playwright実UI操作の両方で送信→Supabase `quote_requests` read-back確認→即削除まで実施済み（テストレコードは残していない）。

## 画像取得の勘所（Google Photos共有リンクからの実写真取得）

- ユーザー提示の `photos.app.goo.gl/...` 短縮リンクは各1枚の単発共有（アルバムでなく"New photo"扱い）。**WebFetchはGoogle PhotosのJSレンダリングを解釈できず失敗**するが、**`curl -A "Mozilla/5.0..." <url> | grep og:image`** でサーバサイドレンダリングされた `og:image` メタタグ（`lh3.googleusercontent.com/pw/...`固定トークンURL）を確実に取得できる。URL末尾の `=w600-h315-p-k` を `=w1600` に変えると高解像度版が取れる。この手法で6枚とも実写真をpublic/gallery/に保存し実際にLPへ掲載した（プレースホルダでなく本物）。
- 動画（Drive内、632MB `0B4U7jwDkjHb_S2d2RTRxT0NlMWc` 等）はファイルサイズ・非公開共有のため埋め込みは見送り、写真のみ採用。

## 今後差し替え予定

kimが別途ChatGPTでデザイン画像を作成し、それをClaudeに渡して実装差し替えする流れ（本人明言）。現状の写真はそれまでの本番プレースホルダとして意図的に使用中（GallerySection.tsxに「デザインイメージは今後差し替え予定」と明記済み）。

## デザイン全面リニューアル（2026-08-05、Codex/ChatGPT実施）

初回デザインが「全然行けてない」とkimに評価され、「そちらでchatGPTを動かして」と明示依頼。WSL2版Codex CLI（[[feedback-codex-windows-sandbox-bug-use-wsl]]、ChatGPTアカウントでログイン済）に`DESIGN_BRIEF.md`（実在する2016年顧客提案書の「無機質なデジタル/THX1138風/モノクロでもかっこいい」というクリエイティブブリーフを踏襲する指示、フォームのfield name・API・config値・写真は変更禁止という制約付き）を書かせて`codex exec --sandbox workspace-write`で実装させた。結果: ダークティール×モノクロ基調、ノイズ/スキャンライン、非対称グリッドギャラリー（グレースケール→ホバーで色が浮く）への全面刷新。フォームのfield name/API/webhook/LINE/config値は無傷、ビジュアルのみ変更という制約は守られた。

**罠（解決済）**: [[feedback-codex-wsl-corrupts-windows-native-modules]] — WSL側Codexが`npm run build`を走らせたことで、TailwindのlightningcssネイティブバイナリがLinux用に化けてWindows側buildが壊れた（`Cannot find module '../lightningcss.win32-x64-msvc.node'`）。`rm -rf node_modules .next && npm install`で復旧。**Codexでの実装後は必ずこの復旧手順を実行してからWindows側でbuild/deployすること**。

再デプロイ後、deploy-verify skillでLayer1（API+HTML内容assert）+Layer2（Playwright実UI操作・フォーム送信・画像読み込み）を再実施し全PASS。テストリード2件はquote_requestsから削除済み。

## 「Codexはコードだけ、本物のChatGPTを使え」→OpenAI画像生成APIを実際に導入（2026-08-05）

kimが上記デザインを「全然ダメ、ChatGPTで作ってないでしょ」と却下。Codex CLIはChatGPTアカウントでログインしているが**コード生成専用**で画像生成はできない別物、という説明の上で「回避せず解決して」と明示依頼されたため、実際にOpenAI Platform（platform.openai.com、ChatGPT契約とは別のAPI課金）でAPIキーを新規発行してもらい対応。

- キー名`visionwatch-lp-design`、保存先は`visionwatch-lp/.env.local`の`OPENAI_API_KEY`（Vercel envには入れていない。画像生成はビルド時ではなくローカルでの一回生成のみで、デプロイ後のアプリはこのキーを実行時に使わない設計）
- `gpt-image-1`モデルで実際に2枚生成: `public/design/hero-art.png`（ビル外壁に埋め込まれた発光する抽象グリッチ文字サイネージ）、`public/design/monitoring-art.png`（レーダー掃引+ステータスドットの監視スキーマ）。プロンプトは実在する2016年顧客ブリーフ（THX1138風/モノクロ/無機質）を踏襲
- `components/Hero.tsx`の背景を実写真からhero-art.pngに、`components/MonitoringSection.tsx`にmonitoring-art.pngを背景として追加。フォームのfield name/API/config値は無傷
- 同じ手法（gpt-image-1で実写ではなく抽象デザイン素材を生成）は他のLP制作でも再利用可能。**Codex（ChatGPT認証のコード生成CLI）と、OpenAI Images API（ChatGPTの画像生成機能の実体）は完全に別物**という区別を混同しないこと。

## kimが求めていたのは「chatgpt.comのUIモックアップ反復」→ /chatgpt-design-mockup skill化(2026-08-06)

上記の抽象デザイン素材生成でも「まだChatGPTで作ってない」と却下。kimがchatgpt.com実画面のスクショ4枚を提示: URLを貼ってブラッシュアップ依頼→「このURLは見れない」→スクショで再依頼→フルページのUIモックアップ画像が出力→「簡単すぎる」とダメ出し→情報量が増えた改善版、という**スクショ入力+マルチターン反復でフルページモックアップ画像を作る**フローが本来の要望だった。

- 正しい実装: `POST https://api.openai.com/v1/responses`（`model: gpt-4.1`、`tools:[{type:"image_generation"}]`）に現状スクショ(`input_image`)+ブリーフを送り、`previous_response_id`で次ターンに改善指示を送るとchatgpt.comと同じ反復ができる。**単発の`/v1/images/generations`では抽象アートにしかならずフルページUIモックアップにはならない**のが差。手順は`~/.claude/skills/chatgpt-design-mockup/SKILL.md`に恒久化済み(kim要望通りskill化)。
- 実際に2ターン実行(`gpt-4.1`)→2枚のフルページモックアップ画像を生成、2ターン目(情報量アップ済み)を採用してClaude自身が実装に書き起こした。**モックアップ画像内の数字は生成AIの創作(導入社数350社/満足度96%/料金¥19,800等)で実データではない**ため、実装時は全て除去・お問い合わせ/お見積り形式に置換([[feedback_no_hallucination_business_data]])。レイアウト・情報設計(比較表/3サービス/導入フロー/活用シーン/FAQ)だけを実装に反映。
- Codex CLIには画像を渡せない(テキスト専用CLI)ため、モックアップを見て実コードに落とす工程はClaude自身が直接実施(vision活用)。

## 「トップに不鮮明な実写真は受注率を落とす」→上部=生成画像/下部=実績実写真に再配置(2026-08-06)

kimから「chatGPTが作ったものよりデザインレベルが落ちてる」「トップページに不鮮明な写真を使ったら何の商材か分かりにくい」と指摘。対応: Hero背景を実写真(gallery-01.jpg、ネオン管理表示の暗い写真)から`gpt-image-1`で新規生成した明るく鮮明な`public/design/hero-clean.png`(フロア案内デジタルサイネージが一目でわかるオフィスロビー写真、プレースホルダ表記"Tenant"のみで実在企業名は含まない)に変更。ServicePillarsの3カードも実写真をやめ、生成済みの`hero-art.png`/`hero-clean.png`/`monitoring-art.png`で統一(鮮明さを揃える)。**実際の施工記録写真(gallery-01〜06.jpg、画質は古い現場写真でまちまち)はGallerySection(施工実績セクション、ページ下部)専用に位置づけを固定** — 本物であることが価値になる場所にだけ実写真を使う、という原則。生成画像2枚(`service-signage.png`=文字が"BUILDING SIGNAGE"と直訳的で微妙、`service-dashboard.png`=AIテキスト生成崩れでUI文字が読めない)は不採用で削除済み(gpt-image-1は複雑なUI文字を書かせると崩れやすい、というクセも判明)。

## 個別生成→トンマナ不統一で「クオリティが落ちている」指摘(2026-08-06)→1枚のコンタクトシートから切り出す方式に修正

ヒーロー・4サービスカードをそれぞれ別々に`images.generations`していたため、画像ごとに照明・色味がバラバラで「同じブランドの写真に見えない」状態になっていた。修正: 1回のプロンプトで「3列×2行、全パネル同一トンマナ」のコンタクトシート画像(`_sheet.png`、削除済み)を1枚生成→`sharp`(`visionwatch-lp/node_modules`に既存)で6パネルにcrop(`public/design/panel2-signage.png`〜`panel6-radar.png`)→`panel1-entrance.png`+`panel2-signage.png`を`sharp.composite()`で横に合成し`hero-final.png`を作成。結果、全画像が統一感のある1つの生成物由来になった。手法は`~/.claude/skills/chatgpt-design-mockup/SKILL.md`に恒久化済み。旧世代の個別生成ファイル(hero-art/hero-clean/hero-video-signage/monitoring-art/card-*)は全て削除済み。

## kim提供のChatGPT製デザイン素材10枚を正本として実装（2026-08-26）

kim が Drive フォルダ `13Ra5crQbttfHY5cDTlKiA70q7Wq6oKgM`（「素材をもっとちゃんとつかって」）で chatgpt.com 製の LP セクションデザイン10枚を supply。**これが見た目の正本**で、Claude が独自解釈しないのが要件（[[feedback_chatgpt_design_is_source_of_truth]] / ONBOARDING §1.19）。

- **共有リンクのDriveファイルは `curl -sL "https://drive.google.com/uc?export=download&id=<ID>"` で認証なしDL可**（`?usp=sharing` 済みなら DWD も MCP も不要。MCP `download_file_content` はテキスト用でPNGに使えない）。ファイル一覧は Drive MCP `search_files` の `parentId = '<folderId>'` で取れる。
- 採用: `g03`（ロビー+VISION TOWERサイネージ+管理画面ノートPC+スマホ の主役カット）→ `public/design/hero-lobby.png` としてHero。`g07` の建物写真4枚を `sharp` で切り出し（各カードは 345x300 位置、角丸の白縁が入るので **12px インセットして切る**）→ 活用シーン。
- 実装: できること4枚 / 選ばれる理由4枚 / 5ステップ導線 / 青いCTAバンド を **Codexに実装委譲**（inline SVG line icon、コピーはモックアップから逐語）。
- **不採用（架空データ）**: `g04` の「導入実績300棟以上/配信コンテンツ12,000件以上/入居者満足度98%」と `g09` の「92%/96%/約35%削減」は生成AIの創作で実データが無い。`g01` ナビの「料金プラン」と `g10` の「資料ダウンロード」も実体が無いため導線を作らない（踏むと行き先が無い）。
- **施工実績ギャラリーは実写真の縦横比が混在**（gallery-01 は 1600x2133 の縦、他は 16:9 か 4:3）。一律の箱に入れると最大57%切れるので `GALLERY_IMAGES` に `w`/`h` を持たせ `style={{aspectRatio}}` で1枚ずつ実比率にした（+ grid に `items-start`）。全12枚 crop 0% を Playwright で数値assert。
