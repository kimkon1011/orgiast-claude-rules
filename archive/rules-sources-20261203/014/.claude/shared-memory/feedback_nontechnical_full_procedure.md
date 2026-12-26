---
name: feedback_nontechnical_full_procedure
description: kim への手作業依頼は「システムに詳しくない人」向けに毎回フル手順で書く（クリック位置・実表示ラベル・失敗時対応まで）
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 4d2912b2-19de-4dfd-98ae-d903cebf1f3c
  modified: 2026-08-26T09:58:00.508Z
---

kim は「基本的にシステム関係はさっぱりわからない」と明言している（2026-08-19 厳命）。
手作業を頼むときは**毎回**、省略せずフル手順を書く。「前に説明したから」「見れば分かるから」は禁止。

**Why:** 実際に3回詰まった。①`Files changed` タブを見ていてマージボタンが見つからない（ボタンは `Conversation` タブ）②ボタン名が `Merge pull request` ではなく **`Squash and merge`**（リポジトリの squash 設定で表示名が変わる）③Anthropic Console の組織が2つ（オージャスト / オージャスト制作部）あり、作成した Workspace が一覧に出ない。いずれも「分かるだろう」と省略した結果で、毎回外れる。

**How to apply:**
- **クリック位置とボタンの実表示ラベル**を書く（色も。「緑の `Squash and merge`」）。UI設定でラベルは変わるので実画面を前提に書く
- **間違えやすい場所を先回りで否定**する（「`Files changed` タブにボタンはありません」）
- **アプリの起動から**書く（「Windowsキー → `powershell` と入力 → Enter → 青い画面」）。PowerShell は**右クリックで貼り付け**まで書く
- **順序依存を明示**（「①が終わってから②。逆順だとエラー」）
- **所要時間の目安**（「所要1分」）
- **失敗時**：何が出たら失敗か / 何を送ればよいか / **壊れないこと**（途中で止まる・バックアップ自動保存）
- **専門用語は1行の日本語で言い換える**（マージ／デプロイ／環境変数）
- コマンドは **1コマンド=1コードフェンス**。複数行に割らない
- 書き終えたら「パソコンに詳しくない人がこれだけ読んで迷わず終われるか」を自問する

第一原則は [[feedback_never_handoff_doable_work]] / [[feedback_minimize_user_work_absolute]]（手作業自体を機械で消す）。それでも残る1操作だけをこの粒度で書く。収録先: ONBOARDING §1.5.1 と rules-extracted/url-and-handoff-format.md。関連: [[feedback_user_handoff_step_detail]] [[feedback_action_url_always]]

**2026-08-26 再発→hookで機械強制**: TETSUKO引き継ぎで genbateam(非エンジニア)に「環境でこれだけ: git clone…」とコマンドだけ提示し、どこで実行するか未記載→kim「手順が全然書いてない。守られない原因を調べて徹底対策を」。**原因=このルールが自己規律のみで機械チェックが無く、長い技術セッションの勢いで逆戻り**（URLルールはhook化で守れていた）。→ Stop hook `~/.claude/hooks/handoff-detail-guard.ps1` を新設・登録(settings.json Stop 3番目, bak=settings.json.bak.2026-08-26-handoff-detail)。検知=応答に「コマンド入りコードブロック＋userへの実行依頼形」があり「どのアプリ/開き方/Claude Codeのチャット/ターミナル等のガイド」が無い→block(過去形の完了報告は通す)。回避=[HANDOFF-DETAIL-OK]。単体テスト5/5 PASS。**相手が Claude Code 利用者なら生コマンドでなく「Claude Codeのチャットにこの1文を貼って」の自然文指示にするのが正解**。教訓: [[feedback_url_no_trailing_text]] と同じく「絶対ルール」要望はhookで実装する。
