---
name: project-fleet-chase-redispatches-decided-expired-mail
description: fleet-chase は expired かつ decision/blocked 済みのメールを再ディスパッチし、pending-decisions が重複登録される（mail-1792314496207-b125667c で4回、2026-10-19〜20）
metadata:
  node_type: memory
  type: project
  originSessionId: 76ae5292-7878-484e-a723-c5c784c106db
  modified: 2026-10-29T01:30:39.829Z
---

fleet-chase が inbox で expired になった受信メールを、過去に CHASE_RESULT: decision / blocked を出したあとも再ディスパッチし続ける。各回のセッションが `pending-decisions.mjs --add` を実行するため同じ判断が重複登録される（cr568 への push 権限付与依頼 mail-1792314496207-b125667c で 4 件。2026-10-20 に 3 件を duplicate に整理、残 20261019220427143-001）。

**Why:** 同じ依頼を何度も処理すると監督トークンを浪費し、kim 宛の判断依頼も重複して届く。期限切れメールへの `--reply` は毎回失敗するので返信もできない。

**How to apply:** fleet-chase 由来の依頼を受けたら、着手前に `pending-decisions.mjs --list --status pending` と過去セッションの CHASE_RESULT を確認し、既に決定登録済みなら再登録せず既存 ID を返信に書く。根本修正は `.work/codex-fleet-chase-redispatch.md`（Codex 指示書、next-session.md に起票済み）。関連: [[project-headless-lane-guard-blocks-cheap-code-after-8-calls]]、cr568 の PR は fork 発で Auto merge ワークフロー対象外のため push 権限付与が唯一の恒久策。

**追記 2026-10-21（lahaina 5文書 push 委譲 mail-20261014162922353-8120 の再ディスパッチ）:** 委譲メールの冪等ゲート「`git ls-remote --heads origin <branch>` が空＝未着手」は、手順末尾の `gh pr merge --delete-branch` 後に偽陰性になる（PR #791 でマージ済みなのに未完了扱いで再送された）。着手前に `gh pr view <n>` か `gh pr list --state merged --head <branch>` で先に確認する。返信は auto-reply（未オプトイン定型文）で done 化されていると `--reply` が拒否されるので、本物の返信は `--force` で 1 回だけ送る（`--sent-status` の resultAt は auto-reply の時刻のこともある）。

**追記 2026-10-29（パレス様フラワーウォール下書き mail-1793162004099-45509619 の再ディスパッチ）:** status=done（resultBody あり）のメールも再ディスパッチされ、下書きを重複作成した（作成直後に削除）。同じ送信元から後で「取り消し」メールも届いていた。外部向け成果物（下書き・送信）を作る依頼は、着手前に `~/.claude/fleet-inbox/<mail-id>.json` の status/resultBody を読み、`grep -l <mail-id> ~/.claude/fleet-inbox/` で後続の取り消しメールを確認し、宛先の Gmail（in:drafts / 送信済み）を照会してから動く。
