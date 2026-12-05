---
status: PROMOTE
count: 5
name: feedback-auto-add-meeting-url-to-calendar
description: 会議が確定したらZoom/会議URLを聞かずにカレンダーへ登録する
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 14411e34-fc72-41a2-be99-2669bf299cea
  modified: 2026-08-07T04:07:16.138Z
---

面談・打合せの日程が確定し、Zoom/Google Meet等の会議URLが判明したら（確定メールや予約確定メールから拾えたら）、**確認を取らずにカレンダーの該当予定へ登録・追記する**。場所欄と説明欄の両方にURL・ミーティングID・パスコードを入れる。

**Why:** 2026-07-27、管理者から「ZOOMのアドレスがカレンダーに入っていない。次回以降、聞かずにカレンダーに入れてください」と明示要望。会議URLの手動確認は手間で、聞かれること自体が無駄。

**How to apply:** 会議確定を検知したら (1) 該当のカレンダー予定が無ければ作成、(2) あれば update_event で location + description に Zoom/会議URL・ID・パスコードを追記。自動付与される Google Meet と実際の会議URL(Zoom等)が異なる場合は「当日はこちらのURL」と明記。関連 [[nf-minpaku-sale]]。

**登録方式（2026-07-30 最終確定＝管理者主催で直接登録）**：claude.aiのGoogle Calendar連携を **管理者@orgiast.jp アカウントで接続**したので、`create_event(calendarId="管理者@orgiast.jp", googleMeetUrl=..., ...)` で **organizer=金功勇/管理者@orgiast.jp** の予定を直接作成できる（8/7 ASSOCIE面談で実績 event id aoj5c70tj9pnbklo0fro6g9n98）。**今後の会議は全部この方式で 管理者主催登録**。会議URLは既に相手へ送付済みのものがあれば `googleMeetUrl` に同じURLを渡して維持する。

※経緯：当初は連携が古川未歩(miho.furukawa0430@gmail.com)認証で 管理者 カレンダーに reader のみ→管理者主催で作成できず `The caller does not have permission`、暫定で古川カレンダー作成+管理者招待にしていた。2026-07-30 に **カレンダー連携を 管理者@orgiast.jp で繋ぎ直し(option B)** て解決。※コネクタ繋ぎ直し直後は稼働セッションにツールが反映されないので、Claude Code 再起動で新セッションにすると Calendar ツールが読み込まれる。

**Meet URLは必ず addGoogleMeetUrl:true で発行する（2026-08-07 重要教訓）**：他アカウント由来のMeetコード文字列を `googleMeetUrl=` や説明欄に貼るだけだと、**予定に正式な会議として紐づかず、その会議室は別アカウント所有**のため参加者に「アクセス許可」ゲートが出て入れない。実際 8/7 ASSOCIE福田面談で旧URL ufn-xtib-krb(旧・古川接続時生成)が入れず発覚。対処＝`update_event(addGoogleMeetUrl:true)` で 管理者@orgiast.jp 主催の正式Meet(ahc-pvgq-hip)を新規発行→conferenceUrlが返る→それを説明欄+相手へ再送。**今後、会議URLはこちらで新規生成する場合 addGoogleMeetUrl を使い、外部由来URLの貼り付けはしない**。旧URLを既に相手へ送っている時は必ず新URLを再送する。
