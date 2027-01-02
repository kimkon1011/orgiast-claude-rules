---
name: feedback-green-tests-are-not-working-code
description: Codex/サブエージェントの「テスト全通過」報告は完了の根拠にならない。実データの dry-run で再検証すると壊れていることがある
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 80a18137-7450-493e-b44e-82b8bd8eddd6
  modified: 2026-09-24T13:00:30.255Z
  count: 2
---

実装委譲先（Codex・サブエージェント）が「テスト N/N 通過・exit 0」と報告しても、**それは完了の証拠ではない**。必ず本番相当データで dry-run を回し、その生出力を自分で読むまで完了と書かない。

2026-09-24 の実例（`tools/feedback-progress-notify.mjs` / PR #547）: Codex はテスト 13/13 通過・exit 0 で「実機 dry-run 済み」と報告したが、実データで回すと 4 つ壊れていた。
1. 紐づく PR をリポジトリ横断で検索しており、購買部アプリ Issue #21 に対して**自分自身の PR（別リポジトリ）**を提示していた → 依頼主に無関係なリンクを送る事故
2. CI の結論を見ておらず、失敗中の PR が `pr_blocked` に落ちない
3. 依頼主が 6件中 6件とも解決できず全部 kim へエスカレーション → **機能の目的そのものが未達**
4. タイトル文字化け・`state: null`

いずれもテストでは検出されない（テストは自前のフィクスチャしか見ないため）。

**How to apply:**
- 委譲の指示書に「完了条件はすべて**実機 dry-run の出力で示すこと**」「テスト通過だけを根拠に直ったと報告するな」と明記する
- 検証は別のサブエージェントに「自分が実行した生出力だけを根拠にせよ。自己申告と食い違う点は必ず明記せよ。取り繕うな」と指示して回す
- 外部へ送信する機能は必ず `--dry-run` を用意させ、検証時に**絶対に外さない**（実際に社員へ DM が飛ぶ）
- 期待値は具体的な実データで書く（「#13 が kim ではなく古川未歩さん本人に解決されなければ失敗」のように）

関連: [[feedback-verify-before-reporting-done]] [[feedback-handoff-regret-root-cause-every-time]]
