---
name: project-gakkai-boehringer-followup
description: 学会協賛ナビに会員登録した日本ベーリンガーインゲルハイム(大手製薬)への個別フォローメール施策
metadata: 
  node_type: memory
  type: project
  originSessionId: 838a3f18-d18f-4948-b1f0-e59777c6b013
  modified: 2026-08-05T12:13:35.673Z
---

[[project-gakkai-db]] の派生。2026-08-05、日本ベーリンガーインゲルハイム株式会社が学会協賛ナビに会員登録(2026-08-04)→古川さん承認(2026-08-05)。担当: 斉藤さわ様 (sawa.saito@boehringer-ingelheim.com)、業種=医薬品、is_competitor=false。

**Why:** 通常は[[project-gakkai-db]]のターゲット定義で「大手製薬は既存ネットワーク確立済みのためNG」だが、今回はインバウンドの自発登録なので例外的にチャンス化。kim指示で個別フォローメールを作成。

**How to apply:**
- **最終的に seisaku-team@orgiast.jp のGmail下書きに作成**(draft id: r-855509854897210444 / r-4434589116291397687 / r5133949671584372831)。件名は「ご登録ありがとうございます」→「貴社に合う学会候補、無料でリストアップ」→「申込締切が早い」の3段階。
- **作成手段**: Gmail MCP(claude.ai Gmail connector)はkim@orgiast.jp個人アカウント固定でseisaku-team宛には作れない。代わりに[[feedback-sa-drive-dwd-pattern]]のDWD SAを使う — aujust-sales-automationに既存の`src/lib/gmail-draft.ts`(`createMaterialDraft`、seisaku-team@ をimpersonate、`gmail.compose`+`gmail.send`スコープ済み)を再利用し、`scripts/`に一時tsxスクリプトを置いて`npx tsx`で実行→終了後に削除。**同様の「seisaku-team@名義でメール下書き/送信」依頼が来たら毎回このパターンを使う**(新規OAuth設定は不要)。
- 最初にkim@orgiast.jp個人アカウントへ作った旧3下書き(r-3478665454724300271等)は誤送信防止のため件名に「[未使用/転記済み]」を付けて無効化済み(Gmail MCPにdraft削除toolが無いため)。
- kimカレンダーに送信タイミングのリマインダー設置済み: 2026-08-12 10:00 JST(フォロー2)、2026-08-26 10:00 JST(フォロー3)。フォロー1は即送信可能な状態で下書き済み(承認当日中)。
- **Gmail MCPはcreate_draftのみでsend不可**。実際の送信はkimが下書きフォルダから手動送信。返信が来た場合は内容に応じてフォロー3の文面調整が必要(カレンダー説明欄に注記済み)。
- 署名は既存の週次アウトリーチテンプレート(`src/lib/outreach-templates.ts`のSIG)と統一: 「株式会社オージャスト『学会協賛ナビ』運営事務局 / 代表取締役 金 功勇 / Email: hospital@orgiast.jp」。**学会協賛ナビの公式問い合わせアドレスは hospital@orgiast.jp**(kim@orgiast.jpではない、tokushoho/privacy/press全ページで使用)。ただし実際の送信元(Gmail From)はkim@orgiast.jp本人アカウントのまま(既存アウトリーチもこの運用、hospital@は署名内の返信先表記のみ)。
- 同種の「会員登録した大手企業への個別フォロー」が今後も発生した場合、このパターン(Supabase membersテーブルで会員特定→Gmail下書き作成→Calendarリマインダー)を再利用できる。

## 索引の要約
- [[project_gakkai_mediakit_and_ad_lp]]
