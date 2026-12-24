---
name: project-makimono-kpi-submissions-dup
description: sub_1d8522f0とsub_10dd878fは同主題の重複と判定、sub_10dd878fを残す判断の根拠
metadata: 
  node_type: memory
  type: project
  originSessionId: ee696566-4c30-4593-8c99-71f356308b70
  modified: 2026-09-06T17:53:55.847Z
---

マキモノ審査待ちの2件（2026-09-06出品、どちらもkim@orgiast.jp、category=開発プロセス）は同主題の重複と判定した。
`sub_10dd878f`（「毎日KPIを見て自分で直す」自律改善ループ、09:58出品）を残し、`sub_1d8522f0`（「無人エージェントの夜間作業をKPI化する」、14:33出品）を却下する。

**Why:** `docs/makimono-auto-review-request.md` §3-②の基準「対策まで書いてある方 > 検出だけの方」を適用した。
`sub_10dd878f`は検出（計測の誤報を先に潰す）＋対策（深刻度別の対処枠配分）＋効果検証（停止/空回り/効果無しの3失敗モードを別々に検知）まで含む上位互換で、`sub_1d8522f0`のKPI設計（消化率・空回り率・コスト削減効果の3指標＋棄却した指標の記録）はその中の計測レイヤーに相当し内容が包含される。
判断は要約(summary)のみから行い、本文全文は未読（このPCにはローカルの投稿ログ`~/.claude/makimono-submissions.json`しかなく、本文はマキモノ本体API側にしかない）。

**How to apply:** このPC（`C:\Users\uers\Downloads\CLAUDE.md配布`）はマキモノ本体リポも`MAKIMONO_ADMIN_TOKEN`も持たないため、実際の却下/承認操作は実行できない（§0チェック済み、該当リポ0件）。
本体リポのあるPC or kim本人が `docs/makimono-auto-approve.md` の承認導線 or 管理画面（https://makimono-md.vercel.app/contribute）から `sub_1d8522f0` を却下、`sub_10dd878f` を承認すること。
実行後は `~/.claude/next-session.md` の該当TODO行（「残TODO（マキモノ審査判定・2026-09-07 追加）」）を消すこと。
関連: [[feedback_makimono_dupcheck_misses_pending]]
