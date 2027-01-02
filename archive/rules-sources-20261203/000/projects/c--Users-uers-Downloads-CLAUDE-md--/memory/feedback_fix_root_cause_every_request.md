---
name: feedback_fix_root_cause_every_request
description: kim の要望・指摘は1件を片付けて終わりにせず、元の仕組み（コード・hook・テスト）まで直す。全PC全アカウント共通ルール（ONBOARDING §1.1「要望は根本から直す」）
metadata:
  node_type: memory
  type: feedback
  originSessionId: a596cefc-5cea-4568-8fea-c11e2e2fbb54
  modified: 2026-10-13T00:19:44.769Z
---

kim の要望・指摘・不満は、どんな内容でも「目の前の1件」で終わらせない。その文・データ・不具合が**どこで作られたか**を辿り、出口や元の部分を仕組み（コード・hook・テスト・自動チェック）で直す。文面ルールの追加だけでは足りない。

**Why:** 2026-10-13、Discord 通知が意味不明だと言われ、その1通を訳しただけで終えた。kim「この件だけ翻訳して終わっていないか。根本解決しているか」「今後あらゆるケースで長期的・根本的に解決し、全アカウント全PCで汎用ルール化して」。「平易な日本語で」という文面ルールはあったのに、差し込む変数から内部用語が漏れ続けていた（[[feedback_discord_plain_japanese]]）。
**How to apply:** 応答前に「1回限りか、仕組みから出た症状か」を判定する。症状なら、応急処置と根本対策を同じ対応の中で行う。終わらなければ「残る原因と次の対策」を書いて自分から続ける。完了報告には「今回の1件」と「再発防止の仕組み」の両方を確認結果付きで書く。全PC配布は ONBOARDING.md→converge（PR rule/root-cause-every-request）。
