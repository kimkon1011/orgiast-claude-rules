---
name: feedback-remote-archived-status-is-ambiguous
description: サーバーの status=archived はスマホでの手動アーカイブと区別できない（CLI 自身も archive する）。スマホ→PC のアーカイブ連動は「導入後のみ・再開済み除外・開いているタブは保護」で作る（2026-10-28 実測）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e0e7ca08-1ff1-4e6d-8214-b63541955f9a
  modified: 2026-11-02T07:21:52.200Z
---

スマホ/claude.ai でアーカイブした会話を PC の VSCode 一覧からも消す仕組み（`tools/sync-remote-archives.mjs` → `purge-sessions.mjs` の reason `remote-archived`、PR feat/sync-remote-archives）を作ったときの実測。

**Why:** `GET /v1/code/sessions` の `status: archived` を見るだけで写すと、作業中の会話まで消える。ローカルに対応がある147件中126件が archived で、今日まさに作業中の `connected` / `worker_status: running` のものも含まれていた。アーカイブ時刻の events にある `control_request {subtype:"end_session", reason:"archived", source:"client", sent_by_account_id:null}` は、スマホでの操作・API での archive・CLI 自身の archive（保存しない設定での終了・致命的エラー・完了時。claude.exe 2.1.312 の静的解析）のどれでも同じ形で、誰がアーカイブしたかは判別できない。VSCode の再起動では archived にならない（10/26以降の50回超の起動時刻とアーカイブ時刻が重ならない）。

**How to apply:**
- 対応付けは transcript 先頭行の `{"type":"bridge-session","bridgeSessionId":"cse_…"}`。同じファイル内では全行同じ ID なので、先頭だけ読めば足りる。
- 安全策は次の3つ。①導入した時刻（state の `since`）より前の archived は永久に対象外 ②アーカイブから60秒より後に user/assistant 行がある会話は除外（実データで1件が正しく除外された）③ `--restore` で戻した会話は `kept`/`keptAt` に入れ、復元後に再アーカイブされたときだけ再び対象にする。
- スマホでアーカイブしても、PC の VSCode タブは開いたまま残る。状態 DB の `panelTabSessions` / `memento/workbench.parts.editor` に ID が残るため、purge の保護で止まる（今日の15件中13件）。この場合は、タブを閉じた時点で一覧から消える。
- 拡張の「アーカイブ」は globalState の `hiddenSessionIds` に ID を足すだけ。外からアーカイブを指示するコマンドは無い（package.json に archive 系コマンドなし）。会話一覧は `list_sessions` を開くたびにディスクから読み直す（`readSessionList` → `buildSessionList`）。
- **2026-11-02 改定（kim 厳命「スマホでアーカイブしたら PC でもタブを閉じ一覧から消す」）**: スマホでアーカイブすると公式拡張がタブ内の会話を空の新規会話に差し替え、タブ名が「Claude Code」になる（名前が消えて一覧にだけ残る＝kim の負担）。PR #1398 で対応済み: vscode-next-session 0.3.8 が「タブ名が X→Claude Code に変わった瞬間」を記録し、台帳の題名と前方一致・10分以内・候補1件のときだけタブを閉じる。purge-sessions は remote-archived だけ globalStorage（hiddenSessionIds）を保護判定から外し、workspaceStorage（開いているタブ）だけで保護する（以前は hiddenSessionIds に入っただけで永久に退避されなかった）。**「Claude Code」という名前だけでタブを閉じるのは引き続き禁止**（待機タブ・作業中の会話を止めた事故がある。[[vscode-hidden-session-restore]] の 10/23 の節）。
- 関連: [[reference-remote-session-archive-api]] / [[feedback-never-archive-unclosed-sessions]]
