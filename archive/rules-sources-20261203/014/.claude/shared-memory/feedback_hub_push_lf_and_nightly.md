---
name: feedback_hub_push_lf_and_nightly
description: 配布ハブは「手動 push」と「CRLF で上げる」の2つで必ず腐る。自動 push + LF 正規化 + 内容一致スキップをセットで入れる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eec6ca02-3ac1-4e6b-b2bd-6c85b18d3037
  modified: 2026-10-01T06:33:24.941Z
  count: 2
  critical: true
  status: PROMOTE
---

共通ルール Drive ハブ `claude-common-rules` が 2026-07-06 のまま凍結し、他アカウントが pull すると
ローカルを退行させる事故が起きた（2026-09-22 genbateam.toho PC が保留判断して発覚、2026-09-23 対策完了・manifest v6）。

原因は2つとも「配布ハブ一般に効く型」だった:

1. **書き戻し経路が手動・特定モード限定だと必ず凍結する**。pull 側だけ自動化しても意味がない。
   正本を編集する側に自動 push が無ければ、ハブは編集した日から腐り始める。
2. **CRLF で上げると内容が同一でも全行バイト差分になる**。受け側が「hub が違う＝新しい」と誤判定して
   不要な上書きを適用する。実際 design-deck.md / gas-project-setup.md は LF に揃えると完全一致だったのに、
   受け側は「hub 版が新しい」と判断して上書きしていた。

**How to apply:** ファイルを配る仕組みを作るときは最初から3点セットで入れる。
(a) 正本 → ハブの一括 push を**夜間タスクで自動化**する（`tools/hub-push.mjs` + `register-hub-push-task.ps1`、毎日 02:40 JST）。
(b) アップロード前に **CRLF → LF 正規化**し、LF 正規化後の内容で一致比較して**同一ならアップロードしない**。
    version の空回転も防げる。
(c) 「CRLF 差だけなら unchanged」を**回帰テストとして固定**する（`tools/hub-push.test.mjs`）。
受け側の手順にも「比較前に双方を LF 正規化」「手元が新しければ上書きせず保留」を明記する。

なお凍結期間中、**hub に一度も載っていない skill が 11 個**あった（autopilot / fleet-mail / makimono-search /
meishi / meishi-order / requirements-freeze / session 系4種 / design-deck）。
退行の調査では「古い版が載っている」だけでなく「そもそも載っていない」も必ず数えること。

**2026-10-01 追記: 対策そのものが消えて同じ故障が再発した。**
`tools/hub-push.mjs` 一式を**未追跡のまま作業ツリーに置いた**ため消失し、夜間タスク `OrgiastHubPush` が
2026-10-01 02:40 に exit 1 で失敗、ハブは 8日間また凍結していた（Drive 側 v6 は無事で退行は未発生）。
CLAUDE.md が参照する `rules/ai-ops-playbook.md` も同時に消えており、ハブから復元できた＝**ハブが実質バックアップとして働いた**。

- **スケジュールタスクが参照する実体は必ず git 追跡下に置く**。Codex への指示に「commit しない」と書かない。
  Codex は指示しても commit を省くことがあるので、**ブランチ・commit・push の有無を毎回こちらで確認する**。
- 新規ツールはリポジトリ規約テストに掛かる。このリポジトリでは main ガードを `tools/is-entry.mjs` の
  `isEntry` 経由にし、`register-*.ps1` は `Resolve-RegisterRepoRoot` でリポジトリを解決して
  **タスクに自ツリーの絶対パスを焼き込まない**。自分で書いたテストが規約と矛盾したら、直すのは実装ではなく自分のテスト期待値。
- **並行セッションが同じ作業ツリーを共有している**ため、`git add` した index は数十秒で流される。
  共有ツリーで commit しようとせず、`git worktree add` で独立ツリーを切ってそこで commit・push する。
  共有ツリーで `git checkout -b` して放置すると、**他セッションの commit が自分のブランチに乗る**
  （2026-10-01 実害: manifest v7 の commit が乗り、どのリモートにも無い状態になった → rescue ブランチへ退避）。

関連: [[feedback_verify_with_readback]] [[feedback_handoff_regret_root_cause_every_time]] [[feedback_concurrent_sessions_share_worktree]]
