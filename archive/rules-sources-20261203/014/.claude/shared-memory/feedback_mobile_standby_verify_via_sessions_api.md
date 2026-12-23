---
name: feedback-mobile-standby-verify-via-sessions-api
description: 「スマホ用セッションが立ち上がってない」の検証は PC 側のタブ数や ListAgents ではなく、サーバー側 /v1/code/sessions で connected かつ remote-control-* 名の件数を数える（2026-10-15 確立）
metadata:
  type: feedback
  originSessionId: 88024740-feee-4c2a-897d-6226d81bc6b7
  modified: 2026-10-15T13:34:46.949Z
---

kim の「スマホ用セッションが立ち上がってない」は**スマホ一覧の見え方**の訴えなので、PC 側の帳簿（拡張の waiting 数、`claude agents --json`、ListAgents の RC 行）で「3 本ある」と答えてはいけない。正は **サーバー側 API** で数える。

**Why:** 2026-10-15 の実測で、拡張ログは waiting 3/3、ListAgents の RC 行は過去の使用済み 13 件 offline だけ、という「PC 側は正常」の情報しか出ず、スマホ側の実体と食い違った。`GET /v1/code/sessions`（[[reference-remote-session-archive-api]] のヘッダで叩く）だけがスマホの「Code」一覧の実体を返す。

**How to apply:**
- 待機セッション = `status=active` かつ `connection_status=connected` かつ `title` が `remote-control-<語>-<語>`（接頭辞 env が「待機」のまま残っているため CLI がスラグ化に失敗し、この名前になる。env を消すと `desktop-2d0r4li-<語>-<語>`）。使われたセッションは会話タイトルに変わるので、この名前＝未使用の待機枠。
- ライフサイクル: 拡張の定期 refresh が最古の待機タブを 1 時間に 1 本閉じ、閉じたセッションはサーバー側で `archived` になる。各待機セッションは約 3 時間生き、`created_at` と `last_event_at` がほぼ同じ時刻（発言ゼロ）。
- 「穴」の検出: active+connected の remote-control-* が 0〜1 本なら不足。履歴は archived 分の `created_at` を並べ、1 時間刻みの作成が途切れた時間帯を探す。
- 照会スクリプトの雛形はこのセッションの scratchpad `list-remote-sessions.mjs`（総数/active/archived と connected 順の表、archived かつ created<24h の表を出す）。恒久化するなら orgiast-claude-rules の tools/ に `mobile-standby-status.mjs` として置く。
- 関連: [[mobile-sessions-vscode-tabs]] / [[feedback-rc-offline-rows-are-stale]] / [[feedback-mobile-sessions-are-vscode-tabs]]
