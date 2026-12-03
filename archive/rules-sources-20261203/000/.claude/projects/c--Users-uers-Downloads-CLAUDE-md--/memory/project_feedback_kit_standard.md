---
name: project_feedback_kit_standard
description: "不具合・要望フォームの全社標準は tools/feedback-kit（2026-10-10 PR #691）。画像添付など必須6機能を install/verify で担保し、デプロイ gate が版・不足を止め、feedback-zero-sweep が毎晩残数0を回す"
metadata:
  node_type: memory
  type: project
  originSessionId: d7a9c07f-df43-4ca2-934e-4d355c3070c5
  modified: 2026-10-10T04:39:32.294Z
---

kim 指示(2026-10-10)「全アカウント全アプリの不具合フォームをテンプレ化し、画像添付・Discordで依頼主報告・毎日残数0を手間なく自動で引き継ぐ」。

- 正本: orgiast-claude-rules `tools/feedback-kit/`（kit.json の requiredFeatures 6つ: image-attach / kind-toggle / title-optional-body-required / notify-on-submit / dm-submitter-on-done / zero-backlog-registered）。GAS 用テンプレは `gas/`、Next 用は `widget/`。packages/ は互換ラッパーだけ。
- **packages/ は onboarding-sync で配られない**（配られるのは tools/ rules/ skills/ だけ）。全PCへ届ける部品は tools/ に置く（no-undistributed-imports テストが検知）。
- 導入: `node tools/feedback-kit/install.mjs --app <dir> [--upgrade]`。検査: verify.mjs。既存アプリの一括検査: `tools/feedback-kit-migrate.mjs --scan <dir>`（2026-10-10 時点で Downloads 配下の30アプリはすべて未導入）。
- 毎晩: `tools/feedback-zero-sweep.mjs`（nightly-batch に登録済み）。登録簿は `tools/feedback-zero-registry.json`。
- 倉庫アプリ（GAS、scriptId 1x0W9Yf…、所有は seisaku-team@orgiast.jp）: 2026-10-10 に DWD で kim に writer を付与し、画像添付と保管倉庫プルダウン（プルダウン設定E列の全件）を @59 にデプロイした。

**Why:** 古いフォームをコピーしたアプリに画像添付が無かったが、gate は「フォームがあるか」しか見ていなかった。
**How to apply:** 新規アプリでも既存アプリの修正でも、デプロイ前に kit の install・verify を通す。Codex のクールダウン中は codex-do が保留して DeepSeek に切り替わらない。実装は `tools/cheap-code.mjs --provider deepseek --prompt-file … --cwd …` で直接流す。
