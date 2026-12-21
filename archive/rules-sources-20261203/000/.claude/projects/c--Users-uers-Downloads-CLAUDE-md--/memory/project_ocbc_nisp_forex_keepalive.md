---
name: project-ocbc-nisp-forex-keepalive
description: "OCBC NISP(インドネシア)口座の休眠防止「100円両替」— Forex Converter手順(最低IDR50,000・6桁PIN)・GoogleタスクID・6ヶ月毎にkimの手で実行"
metadata: 
  node_type: memory
  type: project
  originSessionId: bbd4c705-8543-4e8c-9277-213ad8f8e2c0
  modified: 2026-09-18T15:48:08.675Z
---

kim の Googleタスク「OCBC100円両替（6ヶ月しないと凍結）」（リスト「功勇さんのリスト」/ listId `MDkxMTU2NDkyOTMwNTkxNDExODI6MDow`）。**taskId は都度変わる**（kim が6ヶ月サイクルで立て直す。2026-09-10=X09rWjkxVjlpRngwanZtLQ→消滅、2026-09-19=dTBqZ1g3azFReU1yZEMweg、2026-10-18=ZVAwaGZSQy01eXdweTVYUw に手順メモ済み。ノートは空の新タスクで再出現するので毎回書き直す。ノート原本は ~/.claude/gtasks-drafts/<taskId>.note.md）。再ディスパッチ時は `gtasks.mjs list` でタイトル検索して最新の taskId を使うこと。**OCBC NISP（インドネシア・Tanda360Plus口座）の休眠化防止のため6ヶ月に1回の小額両替が必要。6桁PIN入力があるため必ず kim の手作業**（銀行アプリ=人にしか無い1操作）。

**手順**（動画・リンク共有で誰でも視聴可: https://drive.google.com/file/d/1TQzUtBV0XDh8-Redy_XPNopm_DVibaEQ/view?usp=drive_link ）:
OCBCアプリ → Forex Converter → 「I'd like to buy」でUSD金額入力（**最低取引 = IDR 50,000相当≈¥450**。例: USD 5）→ Continue → 「Choose Source of Fund」でIDR口座選択 → 6桁Transaction PIN → 「Transaction Successful」。手数料 IDR 0。

**休眠ルール**: 取引なし6ヶ月=inactive、12ヶ月=dormant（出し入れ不可=実質凍結、窓口で再開）。**2026-05-08発効で inactive にも月IDR15,000課金**。根拠: ocbc.id 利用規約/料金表/FAQ、問い合わせ Tanya OCBC 1500999。

**How to apply:** このタスクが再ディスパッチされたら: (1) 上記手順+期限超過の緊急性をメモして kim に実行を促す（実行確認前は done にしない）(2) 実行後は due を+6ヶ月に再設定するとよい（gtasks.mjs に due 更新コマンドは無い・2026-09-10時点）。動画解析の再現: `npm i ffmpeg-static`(5秒)でフレーム抽出 → Read→CDN URL→analyze_image で読める（Gemiumへの動画直接送信はclassifier拒否・2026-09-10実測）。

関連: [[feedback_minimize_user_work_absolute]]
