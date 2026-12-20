---
status: PROMOTE
count: 3
name: feedback-action-url-always
description: user のアクション（作業・確認・判断・承認）が必要なものには直リンクURLを毎回必ず貼る。自動通知の本文にも生URL (2026-07-05 判断・確認系に拡張、絶対ルール)
metadata: 
  node_type: memory
  type: feedback
  originSessionId: e15415c2-f1d3-440f-9619-1cfa49a2a957
---

user に手動操作を依頼するとき、**その作業を開始できる直リンクURLを毎回必ず貼る**こと。「開いて〜してください」だけで終わらせない。

**2026-06-11 強化 (絶対ルール):** 手作業を user に振るすべてのシーンで、URL を必ず併記する。「先のメッセージで貼ったから今回は省略」「文脈で分かるはず」型の省略禁止。**ステップ番号で参照する場合 (例: Step 1 / 1番目) は、そのステップに URL を必ず付ける**。

**2026-07-05 拡張 (管理者 明示要望):** 対象は作業依頼だけでなく **user の確認・判断・承認が必要なものすべて**。「この商品でいいか見て」「デプロイ結果を確認して」「どちらか決めて」→ 判断材料の URL を必ず添える。**Discord/メール等の自動通知も同様** — embed のタイトルリンクだけでは不十分、**本文テキストに生 URL を入れる**（スマホでのコピー・共有性）。由来: ヤフオク・スナイパーの新着候補通知（写真 embed 付きだが本文に URL が無かった）。ONBOARDING §1.5.1 に反映済み。

対象になる操作の例（網羅ではない）:
- Apps Script エディタで関数を実行（scriptId → `https://script.google.com/d/<id>/edit`）
- Google Sheet で値を確認・入力（`https://docs.google.com/spreadsheets/d/<id>/edit#gid=<gid>`）
- Google Drive で個別エクスポート（フォルダURL）
- Vercel ダッシュボードで env 設定（プロジェクトURL）
- GitHub Settings で Secrets / branch protection 設定（Settings URL）
- Supabase / Cloudflare / Stripe / Freee 等 SaaS のダッシュボード操作
- npm / PyPI / Docker Hub 等のパッケージページ
- OAuth 同意画面、決済画面、SMS認証

**Why:** user は複数プロジェクトを並行運用しており、scriptId/projectId/sheetId が頭の中で混ざる。URL なしの「〇〇を開いて」は毎回検索する手間が発生する。クリック一発で目的画面に飛べる状態を Claude 側が用意するのが当然のサービス水準。

**How to apply:**
- 同じ会話内で同じURLを複数回貼ることになっても省略しない（毎回貼る）
- 複数操作を依頼するときは、操作ごとに対応するURLを箇条書きで並べる
- ステップ番号で「Step 1 / Step 2」のように分けるなら **各ステップに必ず URL を 1 つ以上添える**
- URL を持っていない場合は「持っていないので教えてほしい」と明示するか、API/MCP で取得してから貼る
- 「画面の場所」ではなく「URL」を一次情報として扱う
- **Google Workspace の URL は `/a/orgiast.jp/` パスを必ず挟む**。詳細フォーマットは [[feedback-google-workspace-url-format]] に準拠（authuserクエリパラメータより `/a/orgiast.jp/` パスが確実）

**過去事例 (2026-06-11):** 学会DB同期 GAS セットアップで「Step 1: setupColumns を ▶ 実行」と書きつつ URL を貼り忘れた → user から「１のURLちょうだい。毎回こちらで作業することがあればURLを一緒に送る仕様にして」と明示要望。**URL なしで手作業を頼んだら即座に依頼として無効** と扱う。

関連: [[feedback-automate-everything-possible]]（できる作業は全部Claude側でやる原則の補完。手動依頼が避けられない場合の体験を最低限まで縮める）

---

## 2026-08-28 再発 → URL 以外にも拡張し、hook で機械強制へ

**同じ指摘を 3 回目で受けた**（2026-06-11 / 2026-07-05 / 2026-08-28）。ルールは存在したのに守れなかったので、
文書だけでなく **Stop hook で機械強制**する形に変えた。

**再発の中身**: 配布インストーラのパースエラーを直した後、管理者 に
「前回と同じコマンドをもう一度 PowerShell に貼って Enter してください」とだけ伝え、
**貼るコマンドも、対象 Doc の URL も本文に書かなかった**。管理者 指示:
> userに作業を依頼する時は、毎回過去を探さなくて良いように、URL等必要な情報を記載するように。
> これはあらゆるケースで汎用の共通ルールにして全アカウントのPCでそのように実装されるように。

**拡張点（URL だけの話ではない）**: 依頼メッセージは**それ単体で実行できる自己完結**でなければならない。
同梱するのは URL に加えて、**実際に貼るコマンドの全文**・ファイルのパスと名前・画面上の場所・戻し方。

**「前回と同じ」「さっきの」「先ほどの」「例の」「上記の」は依頼文では禁止語**。
2回目だから省略してよい、は無い。省略した瞬間に user 側へ検索コストが移る。それが一番の負担。

**機械強制**: `tools/handoff-info-guard.mjs`（Stop hook / orgiast-claude-rules）。
作業依頼を検出したのに URL もコマンドも無い応答を落とす。過去参照フレーズ付きは tier A として最優先で弾く。
`REQUIRED_HOOKS` に入れたので全アカウント・全PCが SessionStart ごとに自動登録・自己修復する。
例外は本文に `[HANDOFF-INFO-OK]`。ONBOARDING §1.5.3 に本文あり。

**教訓**: 同じ指摘を 2 回以上受けたルールは、**文書に書き足すだけでは守られない**。
3 回目を待たずに hook / lint / CI のどれかに落とす。「次から気をつける」は対策ではない
（[[feedback_delegation_gate_enforcement]] と同じ考え方 — 守らせたい行動は機械で検出できる形にする）。

## 索引の要約
- [[feedback_url_no_trailing_text]]
