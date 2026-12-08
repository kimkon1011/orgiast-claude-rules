---
name: project-internal-audit-tool
description: 社内不正・リスク監査ツール tools/internal-audit.mjs（freee支払い赤信号・Gmail/Drive/Discord実在性照合・持ち出し・外部流出・最新不正パターン週次取込）。2026-10-09 kim依頼で V1 着手
metadata:
  node_type: memory
  type: project
  originSessionId: 2d80e764-da9f-4d7a-bf1a-5125d63a1f76
  modified: 2026-10-23T06:53:58.981Z
---

# 社内不正監査ツール V1（orgiast-main `tools/internal-audit.mjs`）

kim 依頼 2026-10-09:「怪しい入出金・知らない振込先（振込と承認は経理2名）・仕事の形跡の有無（Gmail/Drive/Discord）・データ持ち出し／ネットでの売買痕跡・世の中の不正パターンを定期的に自社へ適用」。

## 設計判断（正本はコードと docs/internal-audit.md。ここは経緯だけ）
- 既存 `tools/fraud-audit.mjs`（営業アプリ Supabase deals 専用、PR #656）とは別ツール。共通小関数だけ再利用
- 支払いの正本は freee 会計 API（company_id 11975741、`tools/freee-query.mjs` 経由）。partners の口座名義・口座番号で「同一口座の複数業者」「法人なのに個人名義」を検出するのが肝
- 実在性照合は DWD SA で Gmail(kim@/seisaku-team@/cr@ のみ可)・Drive(フル drive スコープ)・Discord(bot、guild 715211007307284530)。keiri2@ 等は unauthorized_client
- **Workspace 監査ログ(Admin Reports API)は DWD スコープ未付与**（2026-10-09 実測 unauthorized_client）。付与は kim の管理コンソール操作が1回必要。付与前は Drive 権限スキャンで外部共有だけ検知し、レポートに「未確認＋付与手順」を出す
- 最新パターンは web-search.mjs(Gemini 無料枠)→llm-ask で抽出→`~/.claude/internal-audit/pattern-candidates.jsonl`。ルール正本は `tools/internal-audit-patterns.json`（ACFE 不正ツリー 22+件、R01〜R15 対応）
- 週次 月曜 07:00 Windows タスク `OrgiastInternalAudit`、結果は notify-kim で DM
- HANDOFF: scratchpad `HANDOFF-internal-audit-v1.md`（Codex に委譲、ブランチ feat/internal-audit）

## V1 初回実データ実行の学び（2026-10-09、90日窓）
- freee: 取引先 403 / 経費取引 2,981 / 期間内決済 706 / 口座明細 877。Discord guild messages/search は bot token で 200
- 初回レポートが 69,131 行(18MB)。Drive 外部共有の既存分 68,802 件を全部 high で列挙したため → v1.1 でベースライン集計方式＋表 200 行上限に修正
- Drive 所有ファイルは 3 ユーザー合計 32,700 件。1 回の走査で終わらない → 継続カーソル(pageToken)方式
- 誤検知の型: 収納代行(ネットプロテクションズ/ロボットペイメント)が R07 名義不一致、業務委託の個人が R13 high、汎用取引先名(その他/当月払い/アシスタント)の形跡照合は無意味
- Gmail の resultSizeEstimate(603/402/201)は実件数ではない。1 ページ実数で数える
- タイムアウトで殺された実行は run.lock を残す → pid+3h で自己回復
- 本物の手掛かり候補: 法人取引先なのに個人名義口座(R08)、長期未消込の高額出金(R10)、取引先未登録の 60 万円支払
- Codex は `.wt/internal-audit` サブクローンで作業(親ツリーは別セッションが feat/expense-leak-check で使用中)。HANDOFF v1.1 は scratchpad `HANDOFF-internal-audit-v1_1.md`

## V1.1 完了・配布確認（2026-10-09 深夜）
- PR kimkon1011/orgiast-claude-rules#684。v1.1 でレポート 325 行、high 1（株式会社MUGUET の個人名義口座）/ medium 32 / info 28。Web 流出検索 3 件は全て「証拠なし(unsure)」
- 初回 DM は bot ClaudeInboxBridge から kim へ 23:28 に到達、Drive フォルダ「内部監査レポート」(ID 14z8-_-xu2LGSAOA4GRmM5JjWs3L4EqQb、kim@ 所有) にレポートあり（Sonnet が bot REST + Drive MCP で直接確認）
- 週次タスク登録は `~/.claude/nightly-repo`（nightly-bootstrap が origin/main と同期）から `tools/register-internal-audit-task.ps1` を実行する。orgiast-main ではない

## 本番配備（2026-10-09 23:40 JST）
- PR #684 マージ（91d91a8）。`~/.claude/nightly-repo` を main に同期し `OrgiastInternalAudit`（毎週月曜 07:00、`--notify --state-dir ~/.claude/internal-audit`）を登録済み
- `~/.claude/internal-audit/` には今回の state.json / footprint-cache / pattern-candidates / reports/2026-10-09.md を種付け済み（月曜は差分実行）
- 追加 PR: fix/internal-audit-env-fallback（nightly-repo に .env.local が無いので ~/orgiast-main/.env.local へフォールバック。env 無しで freee OK を実証）
- Codex は `.wt/internal-audit` サブクローンの `.git` に書けない（index.lock Read-only）。Codex に commit させず司令塔が commit する。サブクローンの origin は GitHub。pr-merge 前に `git fetch` を忘れると origin/main が古いまま
- 残課題: Workspace 監査ログ(Admin Reports)の DWD スコープは API で付与不可（管理コンソールのみ）。レポートに手順を自動掲載済み。Drive 外部共有ベースラインは数回の週次実行で完成する

## v1.3 汎用取引先名の実名解決（2026-10-23 kim 指摘「汎用取引先名のため照合不能」）
- 週次は 10/12・10/19 に動いた（LastTaskResult 0）が、footprint.mjs の集計が「1 社でも ok 以外→ソース全体 unverified」のため汎用名 3 社で Gmail/Drive/Discord が毎回未確認表示。Drive 外部共有は保存 pageToken が翌週失効し HTTP 400
- 汎用名 3 社(その他 114448264／当月払い 104055245／アシスタント 104096614)は 90 日で 249 件・約 1,700 万円。71 件は口座明細に振込先名あり、178 件は WEB総振で空
- **実名の正本**: 振込予定一覧【経理部】 Sheet `1sqFlqPfYzlQtMPE0r3olyHdeVTtkTdiOefCavUIP0LU`（keiri.orgiast@gmail.com 所有・kim に共有・月別タブ・列: 振込予定日/振込先/依頼金額/二重チェック/freee請求書No./取引先/業務内容）。2026-03 以降は「★アップロード用／振込データ（PayPay）」`17J0_ahQ4rByhv1jEKL3tRpwFcsM7lV_9Z7_BDhRMNbM`。購買依頼フォーム `1Uu0bdtI9AnHVJ9325SsbGIEWxl1uk3z8e9jzp0aF2RU`、アシスタントタスクリスト `13CRscpB6Ks8HTsVvQYJJ66tKcFhyI3Mmpx7yTAzeiGI`（shirakawa@ 所有）
- 購買部アプリ DB（読み取り可）: cases 452（requester/self_purchase_approved_by/budget/purchase_date）, purchase_records 42（vendor_name/amount/created_by）, approvals 26, users 34
- R10 の意味: freee 口座明細 status=1（消込待ち）＝明細は同期済みだが仕訳未登録。「金立替／アメックス」は kim の個人カード立替口座 → 経理の未処理リスト
- HANDOFF v1.3: scratchpad `HANDOFF-internal-audit-v1_3.md`、ブランチ feat/internal-audit-v13（サブクローン）
- v1.3 結果（2026-10-23）: PR #1027。テスト 117 pass。実データ 90 日: Gmail/Discord 147/147 OK、Drive 127/147（長いカナ名義で 400/500 が残る）、実名解決 その他 100%・アシスタント 68%・当月払い 32%（当月払いは 1 振込に複数人が合算されるため同額照合が効きにくい＝次の改善点）。R17 で「承認記録のない購買実績」Alibaba 442,460／松装 150,700 を検出
- v1.3 は PR #1027 マージ（cd98422）、nightly-repo は `main` を別ワークツリー(wt-stuck-dialog)が保持するため `git checkout --detach origin/main` で同期。本番配置先から 14 日窓で実行確認済み
- v1.4（R02 誤検知対策: 楽天形式の受取人名抽出・アシスタント/当月払いは社内区分・カナ名義は照合保留）: R02 25→1 件。固定ワークツリー `.wt/internal-audit-v13-run` で Codex が作業（Codex は「モデル容量上限」で 1 回失敗→再実行で成功）
- Codex の学び: Sheets は全タブ URL 一括だと 400、逐次は 429 → batchGet。秘密マスクに数値ポートを含めると ISO ミリ秒を壊す。口座列は桁数に関係なくマスク

## 罠（追加）
- **CI は npm install なしで node --test を全走**: `postgres` を静的 import すると ERR_MODULE_NOT_FOUND。遅延 import か `tools/lib/freee-auth.mjs` を使う（main 2e2f72f と同じ）
- **PowerShell で `git show x:file | Set-Content -NoNewline` は改行を全部落とす**（配列を区切りなしで結合）。ファイル復元は `git checkout <ref> -- <file>` を使う。2026-10-09 に .gitignore を 1 回壊して push した
- Windows の node テストで `new URL(...).pathname` を cwd に使うと `/C:/...` で spawn が status null になる。`fileURLToPath` を使う。NTFS では 0o600 検査は意味がないので win32 で省く

## 罠
- `orgiast-main/.env.local` の `PURCHASING_APP_DATABASE_URL` が消えていた（2026-10-09）。購買部管理アプリ `Downloads/CLAUDE.md配布/購買部管理アプリ/.env.local` の DATABASE_URL から復元する手順を HANDOFF に入れた
- Windows で ESM の絶対パス import は `file:///C:/...` 必須

関連: [[reference-freee-query-tool]] [[dwd-sa-gmail-drive-api-fallback]] [[secretary-run-access-paths]] [[project-tax-audit-simulator]]
