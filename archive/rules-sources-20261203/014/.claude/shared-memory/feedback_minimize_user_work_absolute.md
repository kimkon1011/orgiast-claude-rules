---
name: feedback-minimize-user-work-absolute
description: 全業務でユーザーの手作業を「機械的に代替不可の最後の1操作」だけに切り詰める最上位原則。準備は全部Claudeがやる
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-04T00:48:40.805Z
---

2026-08-01 kim厳命（「極力ユーザーの作業を減らすように徹底してルール化して」「あらゆる業務で」）。ONBOARDING §1.1 最上位原則に反映済(commit 944aa35)、全PCへonboarding-sync自動配布。

**ルール:** あらゆる業務で、user に残す手作業は「**機械的に代替できない最後の1操作だけ**」に切り詰める。真の例外（OAuth初回同意/APIキー発行/支払い/物理操作）でも、そこに至る準備（install・設定ファイル編集・MCP登録・URL特定・認証フロー起動・値の受け皿作成）は**全てClaudeが先に済ませ**、userには「**このURLを開いてログイン/クリックするだけ**」「**この値を1回貼るだけ**」の状態で渡す。

**How to apply:**
- OAuth: ブラウザ認証URLを出すところまでClaudeが起動する（例: gemini認証で `printf 'Y\n' | GOOGLE_GENAI_USE_GCA=true gemini` を背景起動しブラウザを開かせ、userはログインするだけ）
- APIキー: 発行ページの直リンクまで用意（例: AI Studio `https://aistudio.google.com/apikey`）、受領後は即 .env に永続化して二度と聞かない
- user依頼を書く前に必ず自問「この手順のうち機械化できる部分を全部やり切ったか、残すのは本当に人間にしか無理な1操作だけか」
- **違反**: 「最後の1ステップだけuserに」で準備までさせる／機械化できる設定を手順案内で丸投げ

[[feedback-max-automation-minimum-handoff]] [[feedback-never-handoff-doable-work]] [[feedback-automate-everything-possible]] の強化版・最上位。

## 索引の要約
- §1.1最上位
