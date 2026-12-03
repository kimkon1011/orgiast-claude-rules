---
name: project-workspace-studio-custom-step-blocked
description: Workspace Studio カスタムステップは orgiast.jp では利用不可(2026-09-02確定)。実装は完成・push済みで preview 対象化を待つ状態
metadata: 
  node_type: memory
  type: project
  originSessionId: c94f4190-1ddd-48d9-af61-064516acdb73
  modified: 2026-09-02T10:56:48.369Z
---

Workspace Studio (studio.workspace.google.com) のカスタムステップは **orgiast.jp では使えない**（2026-09-02、kim の管理コンソールで確定）。limited preview の対象ドメインに入っていない。

**確定の根拠（一次ソース）**: 管理コンソール → アプリ → Google Workspace → Workspace Studio → 手順と機能 の詳細画面に並ぶのは9項目だけ — カレンダー / ドライブとドキュメント / Gmail / Gemini in Workspace / Google Chat / Google Meet / ToDoリスト / Gemini Notebook / ツール。公式管理ドキュメントに載っている `Integration settings`（既定オフ）**の項目自体が存在しない**ので、オンにする操作が成立しない。limited preview には公開の申込窓口も無い。

**作って置いてあるもの**: `案件ID → 案件名/クライアント名/フェーズ/進捗率/displayLabel` を返すカスタムステップ。ローカル `C:\Users\uers\Downloads\workspace-studio-anken-step`（git 3コミット）、Apps Script に push 済み（scriptId `1tslciCpHOCUMOWFKuv4XjoeCMh_fOLVLxz8xc9Jo2BHLsoXydZhuck_n`、プロジェクト名「案件情報ルックアップ (Workspace Studio step)」）。kim はテストデプロイのインストールまで完了済み。Layer1 検証 40/40 合格、実データ40件で `C0038` の解決を確認。**preview 対象になれば追加作業ゼロで動く。**

**未検証で残っている1点**: `AddOnsResponseService.newVariableData().addStringValue()` の実在。公式サンプルは INTEGER 出力のみで `addIntegerValue` しか載らず、Apps Script リファレンスは404（preview で未公開）。`addStringValue → addStringValues → setStringValues` を実在判定で試し、全滅なら実在メソッド名を列挙する Error を投げる作りにして回避済み。実機で1回動かせば判明する。

**Why**: 同じ調査を繰り返さないため。Studio は no-code UI 専用で、Claude Code から flow を作る/起動する経路は無い（`workspacestudio.googleapis.com` はホストとして実在するが Discovery 未登録・リファレンス404の非公開API）。

**How to apply**: Google 系の自動化を頼まれたら Studio に寄せない。Gemini は既存3経路（`llm-ask.mjs --provider gemini` / `web-search.mjs` / `gemini-cli` MCP、無料枠5,000回）を使う。Studio で今すぐ使える合流点は **Webhook アクセス（管理画面でオン確認済み・送信専用）** だけで、これは公開エンドポイントを作る話になるので kim の判断が必要。定期的に管理画面の「手順と機能」を見て項目が増えていたら再開できる。[[feedback-verify-before-done]] [[reference-gdoc-editor-command-queue]]
