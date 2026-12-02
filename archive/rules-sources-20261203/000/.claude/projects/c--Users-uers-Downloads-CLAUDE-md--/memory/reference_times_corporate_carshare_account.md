---
name: reference-times-corporate-carshare-account
description: オージャストのタイムズ法人カーシェア（契約先ID 1007894）がログイン不可の原因と復旧ルート。2026-04にクレカ決済停止で凍結→10月退会扱い。法人側はWebフォーム無し=電話、復旧依頼はカーシェア相談フォームで送付可
metadata:
  node_type: memory
  type: reference
  originSessionId: b8612fe3-545d-428d-993f-c68550ee753e
  modified: 2026-11-04T03:24:20.177Z
---

株式会社オージャストのタイムズ法人カーシェア。社内マニュアル正本: Growi p0609（本体）/ p3809（担当者追加）。

- **法人管理者ページ**: https://timesbiz.jp/view/login/login.html（ログイン項目=契約先ID・連絡先担当者メール・パスワード）。契約先ID **1007894**、連絡先担当者 **yasue@orgiast.jp**、マニュアル記載パスワード Partner-123、申込番号 5000028282。別契約（東邦鋼業系）に契約先ID 1107526 / 連絡先 toho@gold.ocn.ne.jp もある。
- **2026-11 時点でログイン不可の原因（実検証）**: パスワード忘れではなく契約の凍結→退会扱い。2026-04-28 に「クレジットカードでのお取引が停止」「新規予約不可（主契約者様のご都合により）」、2026-10-19 に「法人会員をご退会されたお客様へ」通知（いずれも yasue@ 受信）。ログイン試行も、パスワード再発行（1007894＋yasue@ / 5000028282＋yasue@ の両方）も「ID・メールに誤り」で拒否＝組み合わせ失効。原因は4月の登録クレカ決済不能による凍結。
- **法人側にWeb問い合わせフォームは無い**（timesbiz.jp は管理者ログイン/利用者ログイン/FAQ/資料DL/入会申込のみ）。法人の窓口は電話 **0120-82-8924（タイムズビジネスカード事務局・平日9:00〜17:00）** / カーシェア総合 0120-245-037。
- **復旧依頼をフォームで送るルート**: カーシェアの相談フォーム https://share.timescar.jp/view/inquiry/input.jsp は自由記述欄＋カテゴリ「プラン変更/会員追加/ご登録情報について」があり、会員番号（IC管理番号。社内マニュアルの運転者カード番号: 金/オージャスト 0030-707445、安江 0030-707446、東邦鋼業 0031-545264、阿部 0032-483205）で送れる。確認画面に**数字の画像CAPTCHA**（input#captcha、送信ボタン #doOnceSend）。受付番号が出て受付確認メールが入力メール宛に届く。2026-11-04 に問い合わせ番号 **2365141** で送付済（返信は yasue@ 宛・数日〜2週間）。
- 別ルート「退会済みの方向けフォーム」https://inquiry.timescar.jp/view/inquiry/mailAuth.html は**個人情報漏えい確認専用**で自由記述が無く復旧依頼は送れない（メール認証コードのみ）。

**How to apply:** タイムズ管理画面に入れない相談が来たら、まず yasue@（DWD: tools/gmail-search.mjs）で timescar.jp/timesbiz.jp のメールを読み原因を確定。復旧は電話が本筋、書面で残すなら share.timescar.jp の相談フォーム。Playwright は nightly-repo の playwright-core + %LOCALAPPDATA%/ms-playwright/chromium-1243/chrome-win64/chrome.exe。CAPTCHAは確認画面のフルスクショを Read して読む。
