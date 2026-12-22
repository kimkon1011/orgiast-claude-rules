---
name: project-freee-card-reconcile
description: freee のカード明細から AI/クラウドの月額と支払い元を台帳へ自動で埋める仕組み。freee へ到達する唯一の生きた経路は購買部管理アプリのトークン。触る前に読む
metadata: 
  node_type: memory
  type: project
  originSessionId: 276a6a6b-1d38-4ff1-b663-5c547bbcf22c
  modified: 2026-08-30T16:52:25.048Z
---

kim 指示（2026-08-30）「クラウド契約タブのアカウント欄と月額が空。**freee の経費明細から突合して埋めて**」。
PR #167 マージ済み（`orgiast-claude-rules`）/ `購買部管理アプリ` は `a222e00`（ローカルコミットのみ・未push）。

## 経路（新しい鍵を作らない）
freee へ到達できる生きたトークンは **`購買部管理アプリ` の DB テーブル `freee_tokens`(id='default')** だけ。
`lib/services/freeeTokenService.getValidAccessToken()` **経由でしか取らない**。
refresh_token はローテーションする（更新のたび旧が失効）ので、**自前で token を取ると本番アプリが壊れる**。
company_id = 11975741。詳細は [[project_kobaibu_app]]。

| 役割 | 場所 | 実行 |
|---|---|---|
| 集計 | `購買部管理アプリ/scripts/ai-cost-reconcile.ts` | `pnpm tsx --env-file=.env.local scripts/ai-cost-reconcile.ts --months 13` |
| 疎通確認 | 同 `scripts/probe-freee-wallet.ts` | 同上（GET のみ・読み取り専用） |
| 台帳へ書く | `orgiast-claude-rules/tools/cloud-contract-fill.mjs` | `node tools/cloud-contract-fill.mjs --input <json> [--dry-run]` |

`wallet_txns` は **limit 100 で頭打ち → offset ページング必須**。`walletables` で口座名を引く。

## 実データ（2026-08-30 / 14か月）
口座17件（クレカ11枚）。**カード名に下4桁は入っていない**（`金立替／アメリカン・エキスプレス` 等の名義のみ）
→ `支払い元カード(下4桁)` は**機械が書かない**（許可リストに入れない）。名義だけ書く。

**AI/クラウドの支払いはほぼ全部「金立替」＝個人カードの立替**（アメックス / 三井住友VISA / JACCS / 楽天）。
法人カード `オージャスト／三井住友VISAカード` は AI 系に1件も使われていない。

- ANTHROPIC 590件・月 **¥3,193〜¥1,201,172**（2026-07 が ¥120万）＝40倍振れる
- OPENAI は **2026-04 が最終課金**（2025-12〜2026-04 は毎月約 ¥36,000）→ 解約 / カード変更 / 別支払いのどれか
- CANVA / GitHub / Tactiq / Moonshot / Google Workspace は **14か月で課金1回**
  → 年払いか **freee に同期されていないカードで払っている**可能性が高い

## 設計判断（実データを見て変えたもの）
- **月額は「直近3か月のうち2か月以上に課金があるベンダー」だけ書く。値は直近3か月の中央値。**
  14か月中央値だと従量課金の実態と桁がずれ、1回だけの課金を月額として書いてしまう（Tactiq ¥26,361 で実害）。
- **直近3か月の課金が1回以下のものは月額を書かず、最終課金月を警告として出す。**
  解約 / カード変更 / 年払い / freee未同期 を区別できないので断定しない。
- **1ベンダーが台帳の複数行に当たるときは書かない。** `ANTHROPIC` は `Anthropic (Claude Code)` と
  `Anthropic API` の両方に当たり、カード明細では配分できない。推測で片方に寄せない。
- 集計側は `GOOGLE_CLOUD` のように**アンダースコア区切り**、書き込み側の辞書は空白区切りだった。
  揃えないと**全ベンダーが「台帳に行なし」になり、成功したまま何も書かれない**（継ぎ目のバグ）。

## 機械所有列（この仕組みで作った概念・他でも使う）
`最終確認日` と `自動検出` は **`MACHINE_OWNED_CONTRACT_COLUMNS_`** として
「人の非空セルは force なしで上書きしない」ガードの**対象外**にした。
これを分けないと**鮮度を表す列が古い日付のまま固まる**（実測で全行 2026-08-28 のまま動かなかった）。
一般則: **人の入力を守るガードは、機械が意味を持たせている列に掛けてはいけない。**

## 検証の型
`describeCloudContracts`（コマンドキュー）が契約タブを**列を固定して**返す。
**`支払い元カード(下4桁)` は列名ごと応答に出さない**。台帳全文を読まずに読み戻し検証できる。
`--dry-run` でも `cloud-describe` は実行する（内蔵辞書で代用すると予行演習にならない）。

## 次にやること
- 夜間ジョブへの配線（今は手動実行）。kim機の DB とリポが要るので配置先の検討が要る
- `unmatched` 3998件から辞書を育てる（AI系以外の通常経費が大半）
- freee に同期されていないカードの特定（月額がほとんど埋まらない主因）

## 【2026-08-31】無人(auto)セッションから `ai-cost-reconcile.ts` を直接実行すると classifier に止まる
無人 auto-session から `pnpm tsx --env-file=.env.local scripts/ai-cost-reconcile.ts --months 13` を
実行しようとしたところ、Bash 呼び出し自体が **auto-mode classifier に "Blocked by classifier" で拒否**された
（理由詳細は非開示）。同ディレクトリの読み取り専用 `probe-freee-wallet.ts` はブロックされなかったので、
**freee 連携＝金銭データに触るスクリプトの実行が無人セッションでは通らない**設計になっていると推定される。
- **回避しない**: settings.json に許可ルールを足す・別経路(Codex委譲等)で同じコマンドを実行する、は
  「ブロックの意図を回避する」行為に当たるため試みなかった。ブロック＝立ち止まれの信号として扱う。
- **次にやること**: このコマンドは**対話セッションで人が立ち会っている状態で1回だけ実行する**。
  それ以降は `cloud-contract-fill.mjs` 側(書き込み)は既に本番運用可能なので、入力JSONさえ用意できれば
  台帳の月額・支払い元(名義)は自動で埋まる。
- 関連: [[project_cloud_ledger_sheet]] [[feedback_auto_mode_blocks_external_exfil_post]]（同種だが今回は外部POSTでなくローカル財務スクリプト実行がトリガー）

関連: [[project_cloud_ledger_sheet]] [[project_kobaibu_app]] [[feedback_no_hallucination_business_data]]
[[feedback_never_emit_credentials_from_memory]] [[feedback_cli_writes_table_to_stderr]]
