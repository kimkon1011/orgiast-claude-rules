---
name: feedback-google-login-for-gmail-always
description: 社内アプリの外部協力者（税理士等・個人Gmail）は Google ログインで入れるようにする。マジックリンク前提の案内は面倒だと kim が却下（2026-10-02）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9cc98982-0512-4c3e-b8c4-3568fcc4c659
  modified: 2026-10-02T11:32:30.812Z
---

社内アプリ（aujust 営業/経営、以後の全アプリ）に外部協力者や個人 Gmail の人を招くときは、**Google ログイン（Gmail アカウントでワンクリック）で入れる状態まで作る**。「メールアドレスを入れてリンクを受け取る」マジックリンク手順を案内文として渡すのは不可。

**Why**: 2026-10-02、税理士 臼井さん（senkohanabi2@gmail.com）を aujust のログイン許可リストに入れた際、マジックリンクの手順を案内文として渡したら kim が「これは面倒だから、GMAIL でログインできるようにしてよ。今後は、全てそうして」と却下。相手の手順が1つでも増えると、それは kim の手間（説明・フォロー）になる（[[feedback_minimize_user_work_absolute]]）。

**How to apply**:
- アプリ側は許可リスト（staff_members 等）の判定だけ残し、Google OAuth の同意画面は **External（公開）** にして個人 Gmail でも通す。アクセス制御は許可リストで行うので External でも漏れない。
- 新規アプリを作るときは、設計段階で Google ログイン＋許可リストを標準とし、同意画面を Internal で作らない。
- 招待時の案内文は「https://<app>/login を開いて Google でログイン」の1行で済む形にする。
- 関連: [[project_aujust_sales_automation]] [[feedback_handoff_must_be_one_click]]
