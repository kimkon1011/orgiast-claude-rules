---
name: project-plaud-token-same-expiry
description: "Plaud は UT と URT を同じ期限(30日)で発行する。UT 残り5分の更新では毎時実行が間に合わず毎月失効していた→残り7日の前倒し更新で修正(PR#758)"
metadata:
  node_type: memory
  type: project
  originSessionId: dcca2453-f387-48c0-8d69-1586cfb96e64
  modified: 2026-10-13T09:51:42.324Z
---

Plaud の `refresh-user-token` は UT(pld_ut) と URT(pld_urt) を**同じ exp(発行から30日)**で返す。旧 plaud-to-tldv は UT 残り5分で更新していたため、毎時タスクでは5分窓に当たらず、次の実行時には URT も失効 → 自力更新不能 → kim がブラウザ Console から取り直す手作業が毎月発生していた（2026-10-12 22:07 JST 停止、10-13 kim が取り直して復旧）。

**Why:** 「URT は UT より長命」という前提が外れていた。
**How to apply:** 2026-10-13 PR#758 で `userTokenRefreshMode()`(残り7日で proactive 更新、失敗しても続行)を導入し nightly-repo に反映済み。**未検証**: ツール経由の前倒し更新で exp が実際に延びるか → 次の期限 2026-11-12 の7日前(11-05 頃)以降に `~/.claude/plaud-to-tldv-state.json` の urtExp が延びているか確認。延びていなければ Plaud が refresh で exp を据え置く仕様なので別策が要る。関連: [[project-plaud-to-tldv]]
