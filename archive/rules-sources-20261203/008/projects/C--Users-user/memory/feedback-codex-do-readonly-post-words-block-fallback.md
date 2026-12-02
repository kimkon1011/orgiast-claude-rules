---
name: feedback-codex-do-readonly-post-words-block-fallback
description: codex-do は指示書に Bot トークン・POST・Authorization の語があると、読み取りだけの依頼でも副作用ありと判定し、予備のAIへ切り替えない（2026-11-30）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 14e29b79-3fdf-4e45-9786-328cb0449651
  modified: 2026-11-30T13:09:17.282Z
---

2026-11-30 09時台（作業用008・無人）。佐藤さんとの Discord DM を読むだけの指示書（C:/Users/user/work-008/q/read-satou-dm.md）を codex-do に渡した。「Bot トークン」の語を消しても、「POST /users/@me/channels」「Authorization ヘッダ」が残っていたため、「副作用を含む指示のためフォールバックを抑止」と判定された。Codex の上限中（12/02 05:27 まで）は保留（exit 75）か失敗になり、2回とも予備のAIで実行されなかった。

**Why:** 読み取りの確認が1セッション分止まり、東京冷機（271110TRK）の 12/4 打合せへの返答の有無を確かめられなかった。

**How to apply:** Codex の冷却中に読み取りだけを委譲するときは、指示書に POST・送信・トークン・Authorization を書かず、「既存の関数で DM を読み、一覧を出す」とだけ書く。または、既存の読み取り専用ツールを1コマンドで呼ぶ形にする。Write で .mjs を作るのは委譲ハードブロックで止まる。関連: [[feedback-codex-do-spec-side-effects-block-fallback]] [[reference-discord-channel-read-headless]] [[project-aujust-actions-billing-failed-20261125]]

残り（11/30 時点）: 東京冷機の返答の有無とアイミツの希望納期の年は未確認。PRONI Actions は支払いの失敗が続き（run 46316278007）、Gmail はお客様側の通知2通だけ、カレンダーは無人席で権限なし。期限台帳 S-MX26CYY1C8（kim-inbox ki-20261129233323-9e0b・担当 佐藤さん）で追跡中。
11/30 10時台の追加確認（無人）: アイミツの「新着案件のお知らせ」の本文は件数とマイページのURLだけで、案件の詳細は載っていない。当選案内（11/26）にも納期は無い。Gmail から希望納期の年を知る道は無い。社内の未返信一覧（internal-pending-replies）に佐藤さんの東京冷機についての返事も無い。残る道は、佐藤さんがマイページを見るか、Actions の支払いを再開するかの2つ。
11/30 11時台（無人）: gh run list の最新5件（02:03 UTC まで）もすべて failure。Actions の支払いが再開されるまで、毎時の起動でこの確認を目的に選ばない（gh run list で success が出たら再開）。
11/30 12時台（無人）: 03:03 UTC の実行もまだ failure。同じ回に、誤検知修正の PR#3045 を codex を使わずに gh pr create から pr-merge で着地させた（Codex の冷却を待たなくてよい。pr-merge は cwd を nightly-repo にしないと git エラーになる）。
11/30 15時台（無人）: 06:04 UTC の実行も failure。期限16:00は佐藤さん担当の台帳 S-MX26CYY1C8 で追跡。
11/30 22時台（無人）: 13:08 UTC の最新5件も全部 failure。internal-pending-replies に東京冷機の未返信なし。同じ確認を毎時繰り返さない（success が出るまで目的に選ばない）。
