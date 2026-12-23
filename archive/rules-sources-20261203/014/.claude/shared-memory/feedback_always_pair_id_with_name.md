---
name: feedback-always-pair-id-with-name
description: 内部ID(案件ID/ファイルID/チャンネルID)を単独で書かない。ID(名前)の形で必ず併記する
metadata:
  type: feedback
---

**内部ID・識別子を、それ単独で人に見せない。`ID（名前）` の形で必ず併記する。**
kim 指示(2026-08-21):「C0038がなんの案件かわからないので、案件名で毎回書くようにしてくれるかな」。
ONBOARDING §1.5.2 として全社ルール化済み (PR #37 / commit 670d58a)。

**Why**: IDは書いた側には自明でも、読む側は毎回シートを引いて照合する必要がある。
報告のたびにその手間を相手に負わせるのは §1.1(ユーザーの手間を極限まで減らす)に反する。
実際にブース制作アプリの検証報告で `C0038` `C0039` を連発し、kim が「何の案件か分からない」と指摘した。

**How to apply**:
- ❌ `C0038 を処理しました` → ✅ `C0038（株式会社グリーンエナジー＆カンパニー / サステナブル経営WEEK[秋] 2026 — 脱炭素経営EXPO）を処理しました`
- 対象: 案件ID / 顧客ID / Drive・SheetsのファイルID / DiscordチャンネルID / GAS scriptId など人が意味を読めない識別子すべて
- 適用範囲: 応答本文・完了報告・質問・Discord通知・シート書き込み・PRタイトル/本文
- **置き換えではなく併記**。IDは検索キーとして残す → [[feedback-never-paraphrase-searchable-identifiers]]
- 名前は聞かずに引く: ブース制作アプリ案件=`CaseList_listAll` / master task シート row1,row2 /
  Drive=`get_file_metadata` / Discord=`list_channels`。「IDしか分からないので教えて」は §1.1 違反
- 例外: 同一応答内の2回目以降、コードブロック・コマンド引数・ログ生出力
- 参照した案件名の実例は [[project-booth-case-materials-intake]]

## 索引の要約
- `C0038（顧客名/展示会名）`。ONBOARDING §1.5.2、置換せず併記
