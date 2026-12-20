---
count: 2
name: feedback-fleet-resync-frozen-copy
description: 全PC配布は「タスクが実行する実体」まで辿って検証する。.mjs を直しても Windows は .ps1 を実行する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 67c99281-b6df-4819-8b46-6845aa09f577
  modified: 2026-09-01T09:03:51.565Z
---

「中央キューに積んだから全PCに配れた」は**検証していないと嘘になる**。2026-09-01 に配布経路そのものが新ファイルを運べないことを発見した（PR #202）。

**実際の連鎖**: `OrgiastFleetPoller`(schtask, 毎日03:15) → `tools\fleet-poller.ps1` → `~/.claude/hooks/onboarding-sync.ps1`（install 時のコピーで **2026-08-15 で凍結**）→ その中身は **`ONBOARDING.md` の raw URL を1本 `Invoke-WebRequest` するだけ**（157行目・それ以外の外部取得は無い）。`zipball` も `archive` も `tools/` の個別取得も無いので、**`rules-resync` を配っても tools/ は永久に届かない**。

**なぜ気づけなかったか**: `fleet-poller.mjs` には 2026-08-25 に同じ修正が「凍結コピーを叩くな」というコメント付きで入っていた。だから grep すると直っているように見える。しかし **Windows のスケジュールタスクが実行するのは `.ps1`** で、そちらが取り残されていた。**同名 `.mjs` / `.ps1` のペアがあるツールは、片方だけ直っている前提で疑う**こと。どちらが動くかは `Export-ScheduledTask` の `Actions.Exec.Arguments` を見れば確定する。

過去の `rules-resync` 配布（例: 2026-08-31 `webhook-ledger-rollout` の `tools/discord-webhook.mjs`）も同じ理由で届いていなかった可能性がある。

**How to apply:** 全PCへ何かを配ると言う前に必ず3点を実測する。①`Export-ScheduledTask` でタスクが実行する**実体のパス**を確定する（`.mjs` か `.ps1` か） ②その実体のコード内で配布に使われる関数まで辿り、**外部取得の行を grep して何を取ってくるか**を確認する（`Invoke-WebRequest|zipball|archive|raw\.githubusercontent`） ③配布元の raw URL を `curl` して**新機能のマーカーを grep** する（CDN キャッシュで古い版が返ることがある）。①②を飛ばして「キューに積んだので配布済み」と報告してはいけない。

**関連する落とし穴**: `SessionStart` の自己更新（`tools/onboarding-sync.mjs`）は **zip でリポ全体を上書きする**ので、`~/orgiast-claude-rules` へ手でコピーしたファイルは**セッション開始のたびに消える**。実際に本セッションで 17:07 に置いたポーラーが 17:30 に戻された。ローカル検証したいなら「main にマージ → `onboarding-sync --force` で引き直す」が正しい順序。

[[project-thermal-guard-fleet]] [[feedback-check-upstream-before-implementing]] [[feedback-fork-pr-no-push-access]]

## 索引の要約
- .mjs を直しても Windows は .ps1 を実行。凍結コピーは ONBOARDING.md しか運ばない
