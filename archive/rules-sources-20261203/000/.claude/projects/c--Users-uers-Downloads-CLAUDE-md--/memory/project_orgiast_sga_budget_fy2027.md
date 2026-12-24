---
name: project-orgiast-sga-budget-fy2027
description: "2026-10-22 kim 決定のオージャスト 2026.10期(FY27: 2026/10〜2027/09) 販管費上限と粗利目標。年間販管費上限1億円(絶対超えない)・月額上限720万・粗利年1.2億。正本は Drive「オージャスト 販管費管理台帳 2026.10期」"
metadata:
  node_type: memory
  type: project
  originSessionId: ec0bfc25-1d04-4510-b629-f9c043ee775a
  modified: 2026-10-22T10:11:45.700Z
---

2026-10-22 に kim がスマホの claude.ai チャット(Claude Code ではない)で決めた、オージャスト 2026.10期(期首 2026/10/01〜期末 2027/09/30)の販管費・粗利の目標。チャット本文は Claude Code 側に残っていないが、決定値はチャットが作ったスプレッドシートの「設定」タブに「出所：キム指示 2026/10/22」として全部残っている。

**正本シート**: [オージャスト 販管費管理台帳 2026.10期](https://docs.google.com/a/orgiast.jp/spreadsheets/d/1E-MFGU8MSYiWf8BmXXdgIFdlFQuYLa4P9zmlLKd8o6w/edit)（**kim@orgiast.jp** で開く。所有者 kim、マイドライブ直下）。タブ: 月次 / 承認ログ / 設定。

**決定値（設定タブ）**
| 項目 | 値 |
|---|---|
| アシスタント報酬 月額上限 | ¥1,200,000 |
| その他販管費 月額上限 | ¥6,000,000 |
| 月額上限 合計 | ¥7,200,000（年換算 ¥86,400,000） |
| 販管費 年間上限 | ¥100,000,000（**絶対に超えない**） |
| 警戒ライン | 年間上限の累計 90% を超えたら新規支出は原則却下 |
| 粗利 年間目標 | ¥120,000,000（月次 ¥10,000,000） |

**運用ルール（シート設計から読める決定）**
- 月次タブの黄色セル（C・E・K・N列 = アシスタント報酬実績 / その他販管費実績 / 粗利実績 / 臼井さん打合せ日）は毎月 freee の試算表から転記する入力欄。
- 承認ログタブに支出1件ごと「日付・対象月・内容・金額・区分・判定(承認/却下)・理由・freee計上確認」を記録し、当月残枠と年間残枠で判定する。
- 「臼井さん打合せ日」列がある = 月次で臼井さん（税理士側の担当と推定・未確認）との打合せ日を記録する運用。

**チャットからの引き継ぎ書（2026-10-22 kim がアップロード）**: `~/.claude/playbooks/販管費管理オートパイロット.md`。月次タブの列定義（F=C+E、G=承認ログの SUMIFS、L=K−F、B19 消化率≥設定B8 で「警戒」）、承認ログの列（A日付/B対象月 `'2026/10` 文字列/C内容/D金額/E区分/F判定 承認・保留・却下/G理由/H freee計上確認）、運用ループ5段階（支出前の即答承認→毎週月曜レポート→月初の試算表転記＋臼井さん打合せメモ→打合せ後反映→警戒モード自動切替）、Claude Code への依頼5件が書いてある。実装はこの playbook を仕様として Codex に委譲する。→ **2026-10-22 実装完了・kim-PC で稼働中**（PR #980、`tools/sga-autopilot.mjs`、下記「稼働状況」参照）。

**稼働状況（2026-10-22 実装・kim-PC 専用）**
- ツール: `tools/sga-autopilot.mjs`（README: `tools/sga-autopilot.README.md`）。サブコマンド status / approve / sync / weekly / meeting-memo / watch-dm / init-settings / register。
- kim-PC のタスク4本: OrgiastSgaDmWatch（10分毎。kim の Discord DM「支出 内容 金額」「○○に△円」を拾って承認/保留/却下を即答し承認ログへ追記）／OrgiastSgaDailySync（毎日05:40、freee CSV→月次 C/E/K）／OrgiastSgaWeekly（月曜08:30、kim へ DM）／OrgiastSgaMeetingMemo（毎日07:00起動・毎月1日だけ実行、Drive に md 保存＋DM）。
- freee CSV は **週1回・日曜 05:01** に Drive へ落ちる（毎日ではない）。鮮度8日超で注意表示。給与・役員報酬・家賃は月末に税理士計上のため月中の数字は「速報」。
- 科目対応（設定タブ A15〜B19）: アシスタント報酬=外注費（臼井さん未確認）／原価=仕入・外注／売上=売上高。設定タブの値を変えればコード変更なしで反映。
- 初回実行（10/22）: 2026/10 速報 = アシスタント報酬 227,096 / その他 90,481 / 粗利 6,502,711。週次 DM 送信済み。
- 月次 O 列メモが「確定」で始まる行は sync が上書きしない（税理士確定後に「確定」と書けば固定）。
- state: `~/.claude/state/sga-autopilot.json`、ログ: `~/.claude/logs/sga-autopilot/`。

**引き継ぎ書の前提で修正すべき点**: 引き継ぎ書は「freee コネクタなし、kim が月1回数字を貼る」と書いているが、実際は freee 仕訳 CSV が毎日 Drive フォルダ `1c3XZMdq0adkzQ1RKuZ5kI3ozy__R4vsJ`（freee_journals）に落ちている（[[project-orgiast-100oku]]・[[project-orgiast-os]]、DwD は kim のみ）。月次実績の転記は Claude 側で自動化でき、kim の貼り付けは不要。freee API 直結は refresh_token ローテで崩壊した前例があるので使わない。

**未確定（引き継ぎ書 §6）**: freee のどの勘定科目を「アシスタント報酬」に紐づけるか（臼井さん=税理士・会計事務所に確認）／10月発生済み固定費の初期登録／週次レポートの通知先（既定は Discord DM の既存経路 tools/notify-kim.mjs を提案）／臼井さんとの打合せ日程。

**Why:** 2026-07-27 の [[project-orgiast-fixed-cost-reduction-202607]]（月200万削減）の次の段階として、FY27 は「上限額」で管理する方針に変わった。以後の販管費分析・経営司令室・weekly-bot の提案はこの上限と警戒ラインを既知の前提にする。資金繰りの背景は [[project-orgiast-cash-gap-202610]]。

**How to apply:**
- 販管費・粗利の話題では、まずこのシートの「月次」「設定」を読んでから提案する。数値を memory から引用せずシートを正本にする。
- 月次の実績転記（freee 試算表 → 黄色セル）と承認ログ記入は Claude 側で自動化する余地あり（kim の手作業ゼロ原則）。freee 仕訳 CSV は Drive フォルダ freee_journals（[[project-orgiast-cash-gap-202610]] 参照）。
- kim が claude.ai チャットで作業してしまった場合、Drive の当日作成ファイル（`createdTime > 当日 and owner='me'`）を見ると成果物が拾える（2026-10-22 実測）。チャット本文自体はローカルの transcript には無い。
