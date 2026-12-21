---
name: project-furukawa-contract-fee-pending
description: "2026-10-28 kim依頼「古川未歩さん(11月から業務委託)の報酬を、スムーズなら時給1,600円相当になる形で、マニュアルから業務時間をシミュレーションして算定」。10/29 01:00 にタスクスケジューラで Opus の claude -p を自動起動"
metadata:
  node_type: memory
  type: project
  originSessionId: 0331c309-dc7b-4843-9222-dc39031d7630
  modified: 2026-11-12T07:23:54.317Z
---

2026-10-28 kim 依頼。週次枠のリセット後の夜間に着手するよう指示があった。業務一覧は古川さんが 10/28 に Discord DM で送ったもの（prompt.md に原文あり）。

- 起動: タスクスケジューラ `OrgiastFurukawaContractFee20261029`（1回限り、2026-10-29 01:00、終了後に自分自身を削除）→ `C:\Users\uers\.claude\deferred\furukawa-contract-fee-20261029\run.ps1` → `claude -p --model claude-opus-5-5`。指示書は同じフォルダの prompt.md。
- 成果物: Google スプレッドシート「古川さん 業務委託報酬シミュレーション」（時給セルと連動）、REPORT.md、kim への DM。推奨案は「月額固定＋イレギュラーは1件ごと」。
- **古川さん本人への提示は kim の OK が出てから**。
- 失敗した場合（exit≠0 または REPORT.md なし）も notify-kim で DM が届く。

- **2026-10-29 17:56 完了**（01:00 の予約タスクは claude が起動せずに失敗。17:08 に手で起動し、600秒の打ち切りを受けたあと resume で完了）。推奨は案B: 月額固定 36,000円（ネクサス様のみ）／68,000円（＋ADVATEC）／101,000円（＋経営の移行）、イレギュラーは1件ごとで月 20,000円まで。シートの ID は 1aorcNFebOF7pvMIkwlSW4Q4ox2VytTsLtr1eImqfw-g。kim の OK 待ち。

- **2026-11-02 kim 修正**: 時給の想定を 2,000円 に変更（シート B2。古川さんへの書類には時給を書かない）。提案資料・リスト作成・事務局連絡を1件ごとに移した。面談は 10/27 の合意どおり 1回1,000円＋2人目以降1人100円（新卒・中途）／300円（制作D・プランナー）。月額固定は 35,000／67,000／98,000円、1件ごとの上限は月30,000円。古川さん向けの書類は Google Doc 1BDWG5syhc1d7Vx2QfMGAWyNGGXDgxjQLCH1JfdX8HgE（作業ファイル）にあり、送るのは kim の OK 後（Discord で金功勇さんが同席する DM に、PDF で）。

- **2026-11-08 確定・運用開始**: 正本は kim が 11/06 に Discord で送ったシート 1hyJAbXGzsWgtNpCpj5Gon3fA3yGKOkD3Dy9tOOK6L3c（持ち主 cr@、基準タブ「報酬シミュレーション」は月合計の想定 66,304円）。古川さんが内容OK。miho.furukawa0430@gmail.com に編集権限を付与（kim@ では共有が権限エラーになるため、DWD で cr@ になりすまして付与）。月次タブ「2026年11月」「2026年12月」「2027年1月」を作成した。単価は各タブに書き写してあり、基準タブとは連動しない。黄色の件数欄は14行、I30 が「今月の支払額」で、古川さんがアシスタントタスクリストに計上する。**2027年1月末の単価見直しのあと、基準タブを複製して2月以降のタブを作る**（複製後に30行目以降を削除し、緊急対応の超過分の行を20行目に挿入する）。

- **2026-11-11 自動計上を稼働**: PR #1726（kimkon1011/orgiast-claude-rules、tools/furukawa-fee-post.mjs）をマージし、kim-PC にタスク OrgiastFurukawaFeePost（毎日09:15）を登録。毎月1〜7日に前月タブ I30 を、アシスタントタスクリスト（アシスタント様用）1BTSkpcOLZ8F869vnNqPulyvbaZ1Ou7InjH5jsJH4grA の task タブへ「業務委託報酬 YYYY年M月分（古川未歩）」として追加・追従更新する。毎月1日には翌月タブも自動で作る。状態は ~/.claude/state/furukawa-fee-post.json。古川さんには 11/12 に Bot（clawd-connector）から「自分での計上は不要」と補足済み（kim が 11/08 に送った案内は手動計上の旧版だったため）。古川さんの Discord ユーザーID は 1382285704087994413。

**Why:** 社員から業務委託への切り替えで、報酬の根拠を業務量から示す必要がある（偽装請負を避けるため、時間ではなく件数と成果物で決める）。
**How to apply:** 朝に REPORT.md を読み、全文を kim に再掲して OK をもらう。終わったらこのファイルを消す。関連: [[project-rebooth-interview-articles-pending]]
