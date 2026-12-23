---
count: 2
name: feedback-check-allowlist-before-permission-handoff
description: 許可ルール追加を user に頼む前に settings.json の既存 allow を必ず照合。Agent 呼び出しの classifier 拒否は Bash allow では解けない
metadata:
  node_type: memory
  type: feedback
  originSessionId: c3376d89-7ec9-421f-bda5-7b4184610123
  modified: 2026-09-28T11:12:01.745Z
---

[再発防止] 2026-09-28、「Production Deploy」拒否の対策として 管理者 に /permissions で9ルール追加を頼んだが、clasp push/deploy・vercel --prod 等は既に user settings の allow に入っていた（管理者 が「既にある」エラーを踏んで無駄手間）。

**原因**: ①既存 allow を照合せずに手渡した。②拒否されたのは Bash ではなく「本番デプロイを指示する Agent 呼び出し」自体（Agent ツールのプロンプトを classifier が評価）。Bash allow ルールは Agent 呼び出しに効かない。

**Why:** user の手作業は最上位コスト（[[feedback_minimize_user_work_absolute]]）。不要な手渡しは事故扱い（[[feedback_handoff_regret_root_cause_every_time]]）。

**How to apply:**
- 許可ルールを頼む前に `~/.claude/settings.json` の permissions.allow を Read/Grep で照合し、未登録分だけ渡す。
- 本番デプロイ（clasp push/deploy, vercel --prod）はサブエージェントに投げず、監督本体が allow 済み Bash で直接1コマンドずつ実行する。サブエージェント/Codex には実装とテストまで。
- デプロイは allow ルールに字面で一致する素のコマンドで打つ（`clasp push ...` / `vercel --prod ...`）。node スクリプトで包むと allow 対象外になり Production Deploy で拒否される（2026-09-28 実測: vercel --prod 直打ちは通過、clasp push を node 経由で包んだら拒否）。clasp の作業ディレクトリ指定はスクリプトで包まず clasp 自身のオプション（`-P <.clasp.json のパス>` 等）で行う。
- classifier 拒否時は「拒否されたツール名（Bash か Agent か）」を必ず記録してから対策を決める。
