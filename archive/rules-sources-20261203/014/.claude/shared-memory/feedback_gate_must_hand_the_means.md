---
name: feedback-gate-must-hand-the-means
description: 止めるゲート(hook)は「通る手段」を全PCに配ってから有効化する。止めるだけのゲートは開発を止めるだけで無意味
metadata:
  node_type: memory
  type: feedback
  originSessionId: 0b72ebc7-c9a6-4e9c-ad7c-71e46ee02867
  modified: 2026-10-09T15:41:45.843Z
---

止めるゲートを作るときは、止められた人がその場で通れる手段（必要な値・リンク完成形・取得コマンド）を、全メンバーPCに配布してから有効にする（kim 2026-10-09「渡さず開発を停めるだけやったら意味なくない？」）。

**Why:** §2.11 の不具合・要望フォームゲートは、共通フォームの exec URL を kim-PC の feedback-relay.env だけに置いた。そのため大平さんの PC で clasp push が止まり、開発が停止した。さらにゲートには、方式B（リンク1本）を認識しない不具合と、`clasp deployments` を誤検知する不具合もあった。PR #667 で直し、URL は keyserve の `ORGIAST_KEYS_JSON_EXTRA_FEEDBACK` から配布するようにした（read-back 済み）。

**実装済み（2026-10-09）:** PR #667（feedback-form-gate 修正）、#673（全 37 deny ゲートに GATE_CONTRACT 必須・「kim に確認」禁止 lint・読取コマンド corpus・新ゲートは他 PC で 7 日 warn・拒否の自動通報・keyserve 自動取得）、#678（codex-do が /tmp clone での成果を「書き込めていない」と誤検知する件の修正）。調査報告は docs/incidents/2026-10-09-gate-without-remedy.md。同型候補は doc-link-drive / live-artifact-read / pr-handoff（各人の認可依存、未障害）。注意: Codex(WSL) から notify-kim を呼ぶと home が /mnt/c になり user-id ファイルを見つけられず webhook（チャンネル）に落ちる。DM 経路の検証は Windows 側 node で行う。

**全 PC 到達の見える化（2026-10-10）:** PR #687（fleet-convergence-report で PC×OS ユーザーごとに HEAD・hookMissing・keyMissing をフリートシートへ報告、遅延 PC に再同期指示、24h 未収束で kim に DM）、#688/#689（hook のアンカーを `~/.claude/nightly-repo`＝detached HEAD で origin/main 追従の clean checkout に固定、旧パス置換）。kim-PC は hookMissing 0・behindMain 0 をシート 19 行目で確認。他 PC は 10/10 時点で収束報告なし（多くは停止/報告実績なし）。到達確認は `node ~/.claude/nightly-repo/tools/fleet-kpi-fetch.mjs --json` の convergenceReportedAt / hookMissing を見る。`orgiast-main` は他セッションの作業ツリーなので hook のアンカーにしない。

**How to apply:** 新しい deny ゲートを出す前に、①通る手段が kim 以外の PC でも手に入るか、②推奨する導入方法そのものでゲートを通れるか（回帰テスト）、③読取系のコマンドを誤検知しないか、を確認する。拒否メッセージには「kim に聞け」ではなく、完成形か取得コマンドを出す。Vercel の 403 は、認証切れの前に `--scope` の付け忘れを疑う。関連: [[project_feedback_gas_package]]
