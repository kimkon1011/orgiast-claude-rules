---
name: feedback_distributed_script_regression_retry_loop
description: 配布スクリプト（kim が各PCに貼る物）を直すときは①動作で検証②必須部分の契約テスト③更新は受信タスクが自動実行④kim に再実行を頼む前に報告(version=)で反映を確認。011 で貼り直しが5回続いた事故（2026-10-12 kim 指摘）
metadata:
  node_type: memory
  type: feedback
  originSessionId: e1819d47-1188-491a-bdde-afed981f901f
  modified: 2026-10-12T10:20:26.940Z
---

kim が各PCで貼って動かす配布スクリプト（tools/fleet-fix-now.ps1 など）を修正するときの型。

**Why:** 2026-10-12、作業用011 で Codex の担当判定が何度直しても「seisaku-team」のままで、kim に5回貼り直させた。真因は、PR #707 で正規表現置換が広がりすぎて「nightly-repo を最新化する部分」がまるごと消え、以後の版が名簿を更新しなかったこと。Claude は構文チェック(Parser)しかしておらず、動作で確かめていなかった。さらに毎回 kim の画面写真を見てから次の修正を出し、各PCへの反映も kim の貼り付けに頼っていた。kim「どうして何回もユーザーの手間を掛けさせるの？汎用的に他の問題にも共通する解決策を」。

**How to apply（汎用の4点）:**
1. **動作で検証する**: 構文チェックや文字列の有無で済ませない。置換は正規表現でなく「アンカー文字列の完全一致＋置換後に必須部分が残っているか」を確かめる。
2. **契約テストで守る**: 配布物の必須部分（repo 最新化・承諾・登録・照合・報告など）を列挙したテストを置き、消えたら CI で落とす（例: tools/fleet-fix-now-contract.test.mjs）。
3. **反映を人に頼らない**: 修正の配布は受信タスク・日次同期など自動経路で行う（fleet-mail の autoRunFixNow がスクリプト更新を検知して全PCで -NoLogin 実行）。人に頼むのは OAuth・支払いだけ。
4. **頼む前に反映を確認する**: 報告に実行版(version=)と必須項目を入れ、kim に再実行を頼む前に Claude が報告を読んで「最新版で走ったか・前提が満たされたか」を確かめる。

関連: [[feedback_handoff_one_shot_all_cases]] [[project_fleet_mail_cross_pc_messaging]] [[feedback_research_options_before_proposing]]
