---
name: feedback-capability-from-bundle-strings-is-not-evidence
description: アプリの実行能力をバンドル内の文字列grepで推定して誤診した。能力は1コマンド実行させて確かめる
metadata:
  node_type: memory
  type: feedback
  originSessionId: c8a3dcb9-0684-46c8-a47e-23d89cd2c2d5
  modified: 2026-09-25T20:25:27.791Z
---

**アプリが何をできるかを、インストール済みバイナリ/asar 内の文字列の出現回数から推定してはいけない。**

2026-09-17 の実害: Grok Bot (Electron / `%LOCALAPPDATA%\Programs\Grok Bot`) が kim の依頼を実行できなかった原因として、
`app.asar` を grep して `e2b` 25件・`computer_use` 32件・`localExec` 22件 を数え、
「E2B というクラウドsandboxで動いているので kim の PC のファイルは見えない**可能性が高い**」と回答した。
**完全な誤診**だった。kim が実際に実行させたところ `hostname` は `DESKTOP-2D0R4LI`、
`pwd` は `C:\Users\uers`、`ls C:\Users\uers\Downloads` は実物の一覧を返した
= **Grok Bot はローカルで普通に実行できる**。`e2b` の文字列は依存関係か別機能の残骸で、実行先の証拠ではない。

これは [[feedback-external-state-needs-primary-source]] と同じ型の違反を、
「Claude のログ」ではなく「バンドルの文字列」でやったもの。**間接的な痕跡は一次ソースではない。**

## How to apply

- 「このアプリ/エージェントは○○できるか」は、**実際に最小の1コマンドを実行させて出力を見る**。
  ローカル実行かの判定なら `hostname` と `pwd` の2つで確定する（5秒・user の手間も1回）。
- grep の件数・ファイル名・依存パッケージ名から能力を推定した時点で、それは**未確認**。
  「可能性が高い」と書かず「未確認」と書くか、確かめるための1コマンドを先に走らせる。
- 逆に、**失敗の原因を当てにいく前に「本当に失敗したのか」を確かめる**。
  今回 Grok Bot は「うごかない」と報告されたが、実際には実行能力はあり、
  渡した指示の形（複数コマンドを一度に・日本語パス）の問題だった可能性が高い＝原因の切り分け順が逆だった。

関連: [[feedback-handoff-regret-root-cause-every-time]] [[project-aujust-sales-automation]]

## 索引の要約
- バンドルのgrepで能力を推定するな。hostname/pwd を1回実行させて確定する
