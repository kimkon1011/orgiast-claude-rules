---
status: PROMOTE
count: 4
name: feedback-ma-monitoring-gap
description: M&A監視で買い手メッセージを取りこぼした原因と再発防止（監視の空白・広い窓・プラットフォーム内通知の扱い）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 14411e34-fc72-41a2-be99-2669bf299cea
  modified: 2026-08-20T06:38:12.955Z
---

NF民泊売却で、リログループ中山俊平様のM&Aクラウド返信（通知メール 8/18 06:57 info@macloud.jp「メッセージが届きました」／8/19 リマインド）を数日間気付けなかった。

**Why（原因）:** 通知メール自体は監視対象 from:***REDACTED***@macloud.jp で届いていた＝フィルタは正しかった。取りこぼしの真因は**監視が走っていない空白期間**。30分ごとの /loop 監視はセッション依存で、8/12以降は手動確認（「問い合わせきてない？」）に切り替わり、8/12〜8/20の間に自動スイープが一度も走らなかった。その空白に8/18通知が到着し、誰もスイープしなかったため検知が遅れた。加えて macloud/TRANBI は**本文がプラットフォーム内**で、メールは「届きました」通知のみ＝スイープを走らせないと存在に気付けない。

**How to apply（再発防止）:**
1. 手動チェック時のGmailスイープは必ず **newer_than:7d 以上**の窓で行う（従来 newer_than:1d〜2d だと数日の空白で取りこぼす）。空白が疑われる時は newer_than:14d。
2. macloud/TRANBIの **「メッセージが届きました／未読です／スカウト」通知は最優先actionable**。本文はプラットフォーム内でしか読めないので、検知したら即管理者に「該当画面を開いて本文を貼って」と促す（seller/scouts等）。
3. 監視は本来 **恒久実行（cloud schedule）が理想**だが、claude.aiのGmail/Calendarコネクタはヘッドレス/cron実行で未認証になり得るため、cron側でGmailを引けない可能性大。→ 現実解は「セッション再開の都度、空白期間をカバーする広い窓でキャッチアップ・スイープ」を徹底。
4. /loop を使う場合も各巡回の検索窓を newer_than:7d にしておく（1巡回落ちても次で拾える）。
関連 [[nf-minpaku-sale]] [[feedback-auto-add-meeting-url-to-calendar]]。

## 🔴 2026-10-15 追記（実測）: `in:inbox` は M&A メールを取りこぼす
本PC（DESKTOP-63MQR3L）の `tools/claude-ai-run.mjs`（claude.ai コネクタ子プロセス）で seisaku-team@orgiast.jp を実スイープして判明。

**バトンズ等プラットフォーム通知メールには「受信箱(inbox)」ラベルが付いていない**（Gmail フィルタで受信箱を通していない）。
- `after:2026/10/06 in:inbox (実名開示 OR 面談 OR …)` → ヒット124件だが **M&A メールは0件**
- `after:2026/10/06 in:inbox is:unread` → 261件だが **M&A メールは0件**
- `after:2026/10/06 (from:batonz.jp OR from:macloud.jp OR …)`（in:inbox **なし**） → 9件、ここに全て入っていた

→ **M&A スイープで `in:inbox` を付けてはいけない。** 送信元ドメイン（batonz.jp / batonz.co.jp / macloud.jp / tranbi.com / speed-ma.com / cloudsign.jp）＋ `after:` で引く。
旧手順の「newer_than:7d 以上」だけでは足りない。`newer_than:7d` は（in:inbox が無ければ）有効だが、in:inbox との併用が死角。

**2026-10-15 実測の結果**: 2026-10-07 以降、買い手からの新規の質問・面談打診・実名開示依頼は **0件**。
検出は 10/07 14:28 実名開示依頼**承諾**通知（no-reply@batonz.jp・交渉ID 10554535=翠水）／10/12 TRANBI週報（新規交渉0・累計3）／10/13 macloud おすすめ募集（逆方向の案内）のみ。**fujita@batonz.co.jp からのメールは 10/07 以降 0件**。
