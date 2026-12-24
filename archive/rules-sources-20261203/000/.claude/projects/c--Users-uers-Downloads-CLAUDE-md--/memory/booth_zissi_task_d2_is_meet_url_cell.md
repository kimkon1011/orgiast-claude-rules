---
name: booth-zissi-task-d2-is-meet-url-cell
description: "ブース制作アプリ: 実施計画書の Task!D2 は案件専用 Google Meet URL の置き場。既定では「■GoogleMeetURL」ラベル＋社内マニュアルへのリンクが入っている(2026-09-18 全38件実測)"
metadata: 
  node_type: memory
  type: project
  originSessionId: f9a513d9-35cc-482e-8358-220298de4b68
  modified: 2026-09-18T06:25:50.944Z
---

実施計画書(zissi)の `Task` シート `D2` は、**その案件専用の Google Meet URL を貼るセル**。

2026-09-18 に全 38 案件を実測した内訳:
- 32 件: `■GoogleMeetURL` / `GoogleMeetURL` というラベル文字列（社内マニュアル `orgiast-manual.com/12:営業部/WEB会議（オンライン会議）の設定/打合せ用の会議URLの作成を行う(案件用)` へのハイパーリンク付き）。1 件だけ `■実施計画ﾏﾆｭｱﾙ`
- 6 件: 既に実物の Meet URL が入っている
- 0 件: 空

kim 判断（2026-09-18）: **ラベル/マニュアルリンクは無視して上書きしてよい。新規登録時も基本は上書きで OK。**
ただし実装側の判断として、**既に完全な Meet URL が入っている場合だけは上書きしない**（共有済みの部屋を殺すため）。

注意: C0024 は `GoogleMeetURL` の下に `ohu-ekrx-cxi` という Meet 部屋コードだけが手書きされている。完全な URL ではないので「既存 Meet」と判定されず上書き対象になる。

実装は `src/CaseMeet.js`（`CaseMeet_ensure` / `CaseMeet_backfillAll`）。`NewCase_register` の末尾から非致命的に呼ばれる。Meet URL は Calendar Advanced Service でイベントを作り `hangoutLink` を取る方式（Meet REST API v2 は標準 GCP プロジェクトが要るので却下）。

**Why:** D2 を「空きセル」と決めつけて書き込むと 32 案件のマニュアルリンクを一撃で潰す。実際、上書き禁止ガードを入れていたので事故を回避できた。

**How to apply:** 既存スプレッドシートのセルに自動書き込みする機能は、**必ず先に dryRun で全件の現況をダンプしてから**書き込み仕様を決める。「空いているはず」で書かない。[[feedback_readback_verify_after_write]]

関連: [[gas_scope_add_does_not_kill_command_queue]]

## 2026-09-18 の実行結果

全39案件中 **38件** の D2 に Meet URL を投入完了（新規作成31 / 既存Meet温存7）。

**C0037（株式会社さくらコミュニティサービス / CareTEX札幌2026）だけ対象外**。実施計画書
`1a5YLs_sYOs2xxJ-_dTr0Z1iBMt_e9nhkG9e5FbJ48UM` のオーナーが seisaku-team@orgiast.jp で、
orgiast.jp ドメインに **reader 権限しかない**ため kim では書き込めない（読めるが書けない）。
kim 判断（2026-09-18）で**無視してよい**。同じ詰まりは seisaku-team 所有の実施計画書で再発しうる。

Drive MCP の `share_file` による権限付与は **classifier 拒否: Permission Grant** で通らない。
