---
name: reference-google-property-check-tool
description: "GA4/Search Console/GTM の有無を DWD 直照会で確定する tools/google-property-check.mjs（PR #426）と、2026-09-17 実測の全社プロパティ台帳"
metadata: 
  node_type: memory
  type: reference
  originSessionId: 1173dbe4-b373-4a36-85b2-679437634cfd
  modified: 2026-09-16T17:16:58.083Z
---

# google-property-check — Google 系プロパティの一次証拠を取る唯一の経路

`node tools/google-property-check.mjs [--json]`（orgiast-claude-rules / PR #426 で main にマージ済）

DWD（SA `aujust-sheets-reader@aujust-sales-automation` で kim@orgiast.jp を代理）から
analyticsadmin / webmasters / tagmanager の 3 API を direct に照会する読み取り専用ツール。
**Claude の履歴 Grep は外部状態の証拠にならない**（[[feedback-absence-in-claude-logs-is-not-absence]]）ので、
存在/不在を答えるときはこれを回す。

エラー分類が肝。混同すると「無い」と誤断定する:
- `scope_not_delegated` = token 交換の時点で拒否 → **DWD にそのスコープが未登録**（Admin Console で追加が要る）
- `forbidden_no_access` = token は取れた → **DWD は正常で、kim 自身がその API の権限を持たない**

## 2026-09-17 実測（一次証拠）

**GA4: OK — 17アカウント / 21プロパティ**（`--json` の完全版は
`~/.claude/auto-session/runs/2026-09-17-10.google-properties.json`）
- 東邦鋼業 `accounts/32240908` → properties/278904354（G-GL1EVS6L2Q）
- tetsuko `accounts/44647549` → properties/279040608（G-1HZHDD29S2）
- orgiast `accounts/26359261` → properties/279040101（orgiast - GA4）／ properties/540599486（学会協賛ナビ）
- ほか: オージャスト様(event-plus.jp) / Googleサイト（Orgiast）/ Re：ブース / doctorreach / assistant-support /
  グラフィカウィーク / グラフィカウィーク_申し込みフォーム / ヤッテミ！ / yamabata / イベント百貨店
  （はてなブログ・C-1グランプリ・leon・レグルカセはアカウントのみで properties=0）
- 詳細は [[project-tetsuko-ga4-and-search-console-ids]]

**Search Console: OK — 12サイト**
- siteOwner: orgiast.jp / tetsuko.co.jp / toho-kogyo.com / yamabata.jp / ai-daikodo.com(+sc-domain) / expo-index.com / sponsor.gakkaisupport.jp
- siteFullUser: http://tetsuko.co.jp/ / https://toho-kogyo.com/
- siteUnverifiedUser: gakkai-sponsor.vercel.app / exhibition-japan.vercel.app

**GTM: 未確認（不在ではない）** — DWD に tagmanager スコープが未登録。readonly / edit.containers /
manage.accounts / edit.containerversions の**4つ全てが token 交換で拒否**された。
確定させるには Admin Console → セキュリティ → API コントロール → ドメイン全体の委任 で SA client_id に
`https://www.googleapis.com/auth/tagmanager.readonly` を1行足す（公開 API は無い＝UI のみ）。
足せばこのツールがそのまま GTM も返す。

**user 作業ゼロの代替証拠（公開 HTML 実測 / 2026-09-17）**: orgiast.jp に `GTM-PF9V8SR`、
toho-kogyo.com に `GTM-P5PHHSJC` が埋込み済で、`googletagmanager.com/gtm.js?id=<ID>` が
実体（487KB / 440KB）を返す = **コンテナは実在し配信中**。ただし「kim がアクセスできる GTM アカウント一覧」
の API 確定は依然として未確認。関連: [[feedback-gtm-public-container-reveals-ga4-id]]

## 独立再現と出力の決定化（2026-09-17 別セッションで実測）

同じ照会を**別セッションが独立に再実行**して一致を確認（GA4=17 / SC=12 / GTM=scope_not_delegated）。
ただし突き合わせで **Search Console の返却順が毎回シャッフルされる**ことが判明（集合は同一・順序のみ相違）。
一次証拠として前回実行と diff できないのは弱いので、`sortItems()` で `title → detail` の決定的順序に修正
（children も再帰ソート・非破壊）。**PR #427**。修正後は**ライブ連続2回の `--json` が timestamp を除き完全一致**。

→ 証拠を取るときは `--json` を保存し、次回は単純 diff で「変化なし／変化あり」を判定できる。
`checkedAt` だけが毎回変わるので、比較時はそれを落とす。

注意: このツールが返すのは **kim の権限範囲**。0 件でも「世の中に無い」ではなく「kim に見えていない」
でありうる（[[feedback-api-list-is-permission-scoped-not-exhaustive]]）。
