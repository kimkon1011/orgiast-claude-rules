---
name: project-per-user-token-visibility-pending
description: 2026-10-05 kim依頼「全ユーザーのトークン使用量を常時見える化」＋auto-session-tree内訳＋Teamシート規約確認。週次リミットのリセット後の夜間に着手
metadata:
  node_type: memory
  type: project
  originSessionId: 9c99b612-ca68-40e2-90f9-87dd766467da
  modified: 2026-10-09T01:32:02.528Z
---

2026-10-05 kim 依頼、**週次リミットのリセット後の夜間に着手**（kim 指示）。

1. 全メンバー(kim/seisaku-team/nishi/cr/m.kanau/genbateam.toho)の Claude Code トークン使用量を常時見える化（既存の SessionStart の Discord 投稿 hook をPC横断で集約→ダッシュボード／Sheet）。
2. 【2026-10-05 途中経過】scratchpad の tree-jobs.mjs（全フォルダをジョブ単位で集計）では auto-session-tree が上位に出ず、1回目の集計（最後に出た cwd でまとめた）と食い違う。食い違いの原因が未解明なので、まずここを解く。2回目の上位: nightly-repo の autopilot（53セッション、Opus/Fable 100%、10.7%）／CLAUDE.md配布の対話セッション（aujust 11.9%、session-start 9.8%、フライト 9.7%）／プロンプトなし（サブエージェント）17.1%。1回目の値: kim-PC の消費の89%は `~/.claude/auto-session-tree`(290セッション, Opus/Fable 80%)。その内訳をジョブ単位まで分解して、他アカウントへ移す候補を出す。2位 CLAUDE.md配布 9.5%、3位 nightly-repo 1.5%（30日、2026-10-05 実測）。
3. Team プランの規約は 2026-10-05 に support.claude.com で確認済み: 最低2メンバー、Premium の最低数の規定なし（Standard と混在可）、年払いではシート削減・Premium→Standard の変更は次回更新日(2027-04-20)から有効で日割り返金なし、外したシートは別メンバーに再割当可、追加・格上げは即時に日割り課金。メンバーを外すと席が空き、空いた Premium 席は追加購入なしで別メンバーに割り当てられる（公式: "The seat type selector only shows seat types your plan already owns. If all seats of the selected type are assigned, you'll be prompted to purchase one." support.claude.com/en/articles/13133750）。2026-10-09 kim が実施済み: Furukawa Miho をチームから削除し、cr@orgiast.jp を Premium に変更（画面に「Premiumに変更しました」と表示）。現在6人で、Premium 4（kim/cr/nishi/seisaku-team）・標準 2（東邦鋼業・m.kanau）。追加料金がかかっていないかは「請求」画面では未確認。次は、kim-PC の自動ジョブ（nightly の autopilot など）を cr@ のログインで動かす方法を設計すること（例: CLAUDE_CONFIG_DIR を分けて cr@ 用のプロファイルを作る）。

**Why:** kim の週次リミットが逼迫し、他のシートはほぼ使われていない。
**How to apply:** 夜間に着手するときはこのメモから始める。完了したらこのファイルを消す。[[project_cost_monitoring]]
