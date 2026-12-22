---
name: feedback-distributed-script-cache-and-versioning
description: 利用者に渡す配布物(コマンド/リンク/メッセージ)は最初から「貼り替え不要・自動最新」の安定参照(main等)にする。版の揺れは配布者側で吸収(push後raw実配信をcurl検証してから告知)。SHA固定で毎回貼り替えさせない
metadata: 
  node_type: memory
  type: feedback
  originSessionId: eabbb938-34b7-483f-86f1-cce3e59e25a9
  modified: 2026-08-16T06:50:05.722Z
---

**大原則(kim 2026-08-16 厳命)**: 利用者に一度渡した配布物(コマンド・URL・メッセージ)は、**こちらが実装を改善しても利用者が二度と貼り替えなくていい形にする**。設計の最初からそうする。改修のたびに「新SHAに差し替えて」と貼り直させるのは重大な手間で禁止。[[project-ai-executor-tools]] [[feedback-minimize-user-work-absolute]] [[feedback-test-under-real-runtime-conditions]]

**Why(反省・優先順位の誤り)**: 2026-08-16、install-orgiast配布で私は「rawのCDNキャッシュ(~5分)が古い版を返す」correctness問題を避けるため**コミットSHA固定URL**にした。結果、インストーラを直すたびに固定URLが変わり、**kimに配布Doc/コマンドを何度も貼り替えさせた(手打ちで`$`落ち事故も誘発)**。correctnessだけ見てユーザー手間を犠牲にした=優先順位ミス。正解は「**利用者向けは安定参照(main)で固定→揺れ(キャッシュ古)は配布者側で吸収**」。最終的にmain参照へ切替え、以後Doc変更不要になった。

**How to apply**:
1. **利用者に渡す取得URLは"動く安定参照"にする(既定=`/main/`)。SHAでpinしない**。こちらがpushすれば自動で最新が届く=利用者は貼り替え不要。短縮リンク/ブートストラップ経由でも可。「set once、以後不変」を最初から設計する。
2. **キャッシュ古(raw ~5分)は配布者側で吸収する**: (a)pushしたら**メンバーが踏むまさにそのURLをcurlして新機能マーカーをgrep検証**してから「配布可/直った」と言う(憶測禁止=[[feedback-delivery-verify-real-render]]の配布版)、(b)**人が実際にインストール中は小刻みpushしない**(変更はまとめて→push→raw検証→告知)、(c)必要なら告知に「直後の数分はキャッシュ反映待ち」と一言。
3. **配布物に版スタンプ**(`※版 YYYY-MM-DD`)を付け、単一の正本だけ配る。ただし版が変わってもURLは不変(mainなので)＝スタンプは"内容の鮮度表示"用で、URL貼り替えの合図ではない。
4. **利用者に長い文字列を手で編集させない**(手打ちは`$`落ち等で壊れる)。差し替えが要る時も「この1行をコピペで置換」の形で渡す。理想は編集ゼロ。
5. SHA固定を使うのは「**中身が絶対に変わってはいけない一回限りの配布**で、かつ再発行の手間を配布者が引き受けられる」稀なケースだけ。通常のツール配布(継続改善する)は必ずmain安定参照。
6. 切り分け: env埋込(コマンド)とスクリプト本体(raw)は別物。「コマンドは新しいのに失敗」→掴んだ本体の版/キャッシュを疑う。

## 索引の要約
- [[feedback_verify_distribution_by_blob_sha]] [[feedback_distributed_hooks_never_registered_on_windows]] [[feedback_distributed_tooling_silent_noop]]
