---
name: project-kobaibu-handover-to-nishi
description: "購買部管理アプリの開発を nishi@orgiast.jp(GitHub nishiOrgiast)の Claude Code へ移管（2026-09-10 着手 / 09-18 PR #14）。移管の設計判断と残り手順"
metadata: 
  node_type: memory
  type: project
  originSessionId: fb61e6ae-db12-4899-a155-b09aec8f94b9
  modified: 2026-09-30T12:01:18.787Z
---

購買部管理アプリ（[[project_kobaibu_app]]）の開発主体を kim → **nishi@orgiast.jp（GitHub `nishiOrgiast`）** に移管中。

**済（2026-09-10〜18）**
- GitHub `kimkon1011/purchasing-management-app` に nishiOrgiast を **write で招待**（09-18 時点で未承認＝pending）
- 監督 memory にしか無かった運用知識を **`docs/HANDOVER.md`** へ全部移した（Codex 執筆、秘密値なし）。CLAUDE.md/README の「DB=Supabase」を Neon に訂正。**PR #14**（docs のみ）→ kim のマージ待ち
- Drive の購買依頼SS・許可リスト・領収書フォルダ・freee Doc は orgiast.jp ドメイン閲覧可のため共有操作は不要だった

**設計判断（再確認不要）**
- **本番 env / Neon / Vercel / GCP / freee 認可は kim 側に残す**。nishi のローカルは README のデモモード（PGlite + `AUTH_DEV_BYPASS=1`）が既定。PR → kim マージ → Vercel 自動デプロイで本番反映
- 秘密値を1ファイルに集約して Drive で渡す操作は **auto classifier が2回ブロック**（`vercel env pull`＋集約、集約単体）。押し通さず「env は渡さない」設計に切替。Vercel Pro のシート追加（$20/月）は不採用
- **PR マージも classifier 拒否（Merge Without Review）**→ マージは kim の1タップ
- nishi の Discord user は「西」姓が5人いて特定不能。内部宛メッセージは CLAUDE.md 規約により Gmail 送信禁止＝チャットに本文提示して kim が転送

**2026-09-22 再開時の実測**: 09-10 の招待は **7日で expired**（invitation id 332444845）。削除して `gh api -X PUT repos/kimkon1011/purchasing-management-app/collaborators/nishiOrgiast -f permission=push` で貼り直した（新 id 334144821）。**招待は7日で切れるので、kim への転送が遅れたらまた失効する**＝転送と同日に貼り直すこと。PR #14 は 09-22 時点でも open、`tools/pr-merge.mjs` はまた **classifier 拒否 [Merge Without Review]**（2回目・再試行しても無駄）。

**2026-09-30 完了確認**: PR #14 は 09-22 05:34 にマージ済み、nishiOrgiast は collaborator（招待承認済み）。移管の準備は完了。以後の購買部アプリ PR（#15〜#17 等）は nishi 側の作業が主体になり得るので、kim 側セッションはレビュー・マージ・本番 env 対応に徹する。

**残り**: ③nishi 側 Claude Code が HANDOVER §7 で自走（観察のみ）。kim-PC の `OrgiastFeedbackIntakeFast`（Issue 化）と夜間 auto-session はそのまま稼働（移管後に nishi の PR と競合しないか要観察）
