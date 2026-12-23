---
count: 2
name: feedback-fleet-mail-004-identity-verified
description: 作業用004の実体は fleet-mail ラベル kimko-PC（DESKTOP-PPD5V8I/nishi@）。--to kimko-PC で正しく届く。稼働中への重複送信はしない
metadata:
  type: feedback
---

作業用004（民泊用）の Claude への fleet-mail は `--send --to kimko-PC` で正しく届く（完全一致、--force 不要）。2026-10-23 実測: 台帳 kimko-PC 行 hostname=DESKTOP-PPD5V8I / claudeAccount=nishi@orgiast.jp / codexLogin=済(nishi@)、beacon で fleet-mail poll 稼働中（19:06 JST 時点）。fleet-pc-map の 2026-10-09 訂正（管理者 スクリーンショット）で DESKTOP-PPD5V8I=Chromeリモデ「作業用004 民泊」と確定済み。`--to 作業用004` は完全一致せず候補 kimko-PC で止まる仕様（prefix 解決のみ）。

**Why:** 旧memory（feedback-fleet-mail-004-label-unresolvable、削除済み）は「作業用004とkimko-PCが同一ホスト名を報告＝別PC衝突の恐れ」と誤読して --force 送信を禁止したが、同一実機だった。2026-10-23 の移管は Drive 引継書＋人の貼り付けで成立したが、以後は fleet-mail で直接依頼できる。

**How to apply:** 004 へ依頼するときは `--to kimko-PC`。ただし 004 側で同題材のセッションが動いている形跡（引継ぎフォルダ等への新規成果物）があるときは、並行セッションの重複実行を避けるため送らない（2026-10-23 夜は引継ぎ Phase 0 進行中につき見送り実測済み）。送信前に台帳（fetchFleetSheetRows）で hostname・claudeAccount を再実測してから送る（[[feedback-verify-both-identities-before-integration]]）。関連: [[project-hdd-backup]]

## 索引の要約
- DESKTOP-PPD5V8I/nishi@ と台帳実測。--to kimko-PC で直接依頼可（稼働中への重複送信禁止）
