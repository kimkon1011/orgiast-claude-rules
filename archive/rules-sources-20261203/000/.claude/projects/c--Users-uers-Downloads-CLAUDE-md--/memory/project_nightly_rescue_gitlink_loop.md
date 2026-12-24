---
name: nightly-rescue-gitlink-loop
description: "nightly-bootstrap の rescue ブランチが 2 分ごとに無限生成した事故（2026-10-09）。入れ子 clone を `git add -A` が gitlink 化して回復不能 dirty になる"
metadata:
  node_type: memory
  type: project
  originSessionId: 0b72ebc7-c9a6-4e9c-ad7c-71e46ee02867
  modified: 2026-10-09T14:44:13.043Z
---

2026-10-09 21:35〜23:00、`~/.claude/nightly-repo` で `rescue/auto-session-*` が 2 分ごとに 60 本以上 push された。原因: eval ハーネスが `nightly-repo/scratch/eval-20261009/repo` にリポ丸ごとの入れ子 clone を置き、最初の rescue の `git add -A` がそれを **gitlink（160000）として commit**。以後「サブモジュール内に未追跡あり（S..U）」で恒久的に dirty、`add -A` でも直らず commit が失敗、毎 tick 新ブランチ。`.git/info/exclude` は追跡済み gitlink には効かない。

止血: nightly-repo を main に戻して ff（gitlink が消える）→ exclude に `scratch/` `.work-*/`。恒久対策: PR #680 / #683（同一 dirty 状態の rescue は 1 回・6 時間後再試行 `RESCUE_THROTTLED`、入れ子 git と scratch を dirty 判定・退避から除外、失敗理由をログ、ループ検知で kim に通報、`.gitignore` の scratch を add の除外引数に渡すと git がエラーになる罠も修正）。

毎時の `~/.claude/tools/sync-orgiast-main.ps1` も orgiast-main が dirty な間は毎時 1 本 rescue を積んでいた → PR #685 で `tools/rescue-policy.mjs` に抑制を共通化（6 時間抑制・除外規則・24 時間見送りで kim に DM）、同期側は一時インデックス退避でブランチ切替をしない方式に変更。kim-PC は 23:42 に `SYNC_SELF_UPDATE` で置換済み。

origin の rescue/* 475 本のうちノイズ 370 本を削除（`~/.claude/archive/rescue-branches-20261009.bundle` に退避、verify 済み）、実変更を含む 105 本は保持（一覧 `…-kept.txt`）。Codex サンドボックスは `~/.claude/archive` に書けないので、archive への退避を伴う作業は Windows 側の Sonnet agent で行う。関連: [[feedback-gate-must-hand-the-means]]
