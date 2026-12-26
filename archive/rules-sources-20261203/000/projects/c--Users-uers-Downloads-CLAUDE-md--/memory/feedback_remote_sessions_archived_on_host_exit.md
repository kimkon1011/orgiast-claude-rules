---
name: remote-sessions-archived-on-host-exit
description: スマホの Code 一覧から大量に消える真因は Claude Code 本体が PC 側プロセス終了(host_exit)で自動アーカイブすること。自前ツールのせいではない。判別と復元法
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4de6033a-752f-4e17-8bd2-d2c1664db1b2
  modified: 2026-10-29T02:09:12.617Z
---

「スマホで大半のセッションが見えない」（2026-10-29 kim）の真因: **Claude Code 本体の remote-bridge が、PC 側の claude プロセス終了時（VSCode 終了・再起動・タブを閉じる）に `POST /v1/code/sessions/{id}/archive` を自動で打つ**（バンドル内 `[remote-bridge] Torn down (archive=…)`）。VSCode を1回閉じるだけで開いていた全セッションが一斉に消える（10/26 17:56 に約10件、10/28 11:17〜22 に約30件）。

**Why:** 自前の purge-remote-sessions（明示クローズ分だけ・記録 `archived-remote-sessions.jsonl`）を最初に疑ったが、記録は累計35件で説明できなかった。サーバーを直接照会して判明した。

**How to apply:**
- 判別: `GET /v1/code/sessions/{id}/events?limit=20` に `event_type:"system"`, `payload.reason:"host_exit"` があれば本体の自動アーカイブ。無ければ手動アーカイブ。
- 一斉消失の時刻の直後に `%APPDATA%\Code\logs\<起動時刻>` フォルダがあれば VSCode 再起動が引き金（再起動・スリープの記録が System ログに無くても起きる）。
- 復元: `POST /v1/code/sessions/{id}/unarchive`。2026-10-29 に直近7日・タイトルありの未クローズ分 123件を戻した（記録 `~/.claude/unarchived-remote-sessions.jsonl`）。active 63→186。**7日で区切ったのは不足だった**（kim「まだ大半が見れない」）。同日、期間無制限・host_exit 以外（10/15・10/22 の一括アーカイブ等）も含め「タイトルあり・purge 記録なし・ローカル未クローズ」を全部戻した（240件、active 191→433）。kim の言う「見える」は件数の多さ。復元範囲は期間で切らず、明示クローズかどうかだけで決める。
- 再発防止（PR #1268 マージ済み 97830c2）: `tools/restore-remote-sessions.mjs`（purge-sessions --hook から15分毎）が「最新アーカイブ直前2分以内に host_exit」のものを戻す。`sync-remote-archives.mjs` も同じ判定でローカル退避から除外（放置すると VSCode 一覧からも消える）。戻した後に kim が手動でアーカイブし直したものは戻さない。
- 関連: [[feedback-never-archive-unclosed-sessions]] [[vscode-hidden-session-restore]] [[mobile-sessions-vscode-tabs]]
