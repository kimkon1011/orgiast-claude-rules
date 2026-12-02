---
name: project-next-actions-suppress-pr2996
description: "推奨から雇用契約書（完了済み）と Amazon T-11067（判断待ち）を除外する PR #2996。11/29 マージ・効果確認済み＝解決"
metadata:
  node_type: memory
  type: project
  originSessionId: 3fbd58e3-136d-4120-8a47-aea83c438513
  modified: 2026-11-29T07:14:37.591Z
---

2026-11-29 無人セッション。next-actions が next-session.md 全文を入力にするため、完了済みの「次の1目的: 雇用契約書」が11/25以降毎朝推奨に出ていた（無人では next-session.md 編集が権限拒否）。
`config/next-actions-suppress.json` に2件追加した PR #2996 は 2026-11-29 11:41 JST MERGED（CI 全緑）。同日 16:14 に nightly-repo で next-actions を再生成し、推奨から2件とも消えた（T-11067 は「除外した候補」節へ）ことを読み戻しで確認＝解決。
残り: 作業ツリー `C:\Users\uers\.work-na-suppress-1129` の削除許可待ち、next-session.md の目的行（完了済み雇用契約書）を対話セッションで「未定」に直すこと。

**Why:** 無人セッションが毎時この2件を候補に拾って空振りしていた。
**How to apply:** 再調査不要。11/30 朝の推奨確認も不要。関連 [[project-amazon-associates-payout-hold]] [[feedback-unattended-next-session-edit-denied]]
