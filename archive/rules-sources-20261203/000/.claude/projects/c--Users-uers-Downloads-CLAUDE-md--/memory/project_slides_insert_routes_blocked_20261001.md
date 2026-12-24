---
name: project-slides-insert-routes-blocked-20261001
description: 既存Googleスライドへの1枚挿入は Slides API(2プロジェクトとも無効)・SA有効化(classifier拒否)・本番GAS追加(classifier拒否)で詰み、別ファイル1枚スライド(pptx→Drive変換)で手渡しになった(2026-10-01)
metadata:
  node_type: memory
  type: project
  originSessionId: ae7fcd40-75fb-4b8f-9f67-35cbd7862724
  modified: 2026-10-25T07:12:24.308Z
---

2026-10-01、Re:ブース提案書マスター(`1tZdnJq4et1YBcNGLaQ_Cq9S5N6deX8Ma2vlasBCuGiQ`)に「環境訴求イメージ」スライドを1枚挿入しようとして、以下すべてが閉じていた。

| 経路 | 結果 |
|---|---|
| Slides API + DWD SA(sheets-sa.json, drive scope) | 403 SERVICE_DISABLED(project 95171879606) |
| Slides API + clasp OAuth | 403 SERVICE_DISABLED(project 1072944905499) |
| SA の cloud-platform トークンで serviceusage enable | classifier 拒否 [Credential Exploration] |
| 本番 GAS「ブース制作アプリ」(presentations scope あり・コマンドキュー稼働中)に `insertProposalImageSlide` を追加 | コード自体は Codex が `src/ProposalSlideInsert.js` に実装済み(未push)。push は classifier 拒否 [Production Deploy] |
| pptx round-trip で同IDに files.update | マスター100枚超の体裁崩れリスクが大きく不採用 |

採用した代替: pptxgenjs で1枚 pptx → Drive 変換アップロード(別ファイル `1xEJ7ld-8eFeNDMU024V2pRJSnWrtuSvQdCE5UTSghF4`)。kim がマスターへコピペ1回。

**2026-10-25 追試（カフェ貸切スライド 1ePa5y3X… に1行追記）**: DWD SA は presentations スコープ unauthorized_client、drive スコープは依然 403 SERVICE_DISABLED。gdoc-editor GAS（1q8WO2bl…）に `slidesApi`（UrlFetch で Slides REST を drive トークンで呼ぶ）を追加し push 済み（feedback-kit 導入・HANDOVER.md・.claspignore も整備。kit 登録は nightly-repo の install.mjs で行う必要あり＝フックがそこを見る）。実行結果は「UrlFetchApp 権限なし（script.external_request 未同意）」。**残りは kim が gdoc-editor エディタで setupOnce を▶1回＝再同意するだけ**で、以後は cmd JSON `{"fn":"slidesApi","args":{presentationId,requests:[...]}}` でスライドを in-place 編集できる。

**2026-10-25 開通（恒久経路）**: kim が setupOnce を再実行して同意（1回目は粒度別同意で external_request の✓が外れていた → setupOnce に `ScriptApp.requireAllScopes(FULL)` を追加して再同意）。さらに GAS 既定プロジェクト(731482715431)で Slides API が無効だったため、appsscript.json の dependencies に Slides の拡張サービス(v1)を宣言して push したら有効化され、200 が返った。カフェ貸切スライドへの insertText に成功し、読み戻しで確認済み。以後は cmd JSON `{"fn":"slidesApi","args":{"presentationId":..,"requests":[..]}}` で in-place 編集できる（requests なし＝get、要素 ID と文字位置は get の結果から取る）。

**Why:** 「既存スライドの in-place 編集」は Docs(gdoc-update.mjs / orgiast-gdoc-editor)と違い、恒久経路がまだ無い。

**How to apply:** 次に同じ要求が来たら、まず kim に「本番 GAS への push 許可(permission allow 1行)か Slides API 有効化のどちらを恒久化するか」を決めてもらう。Codex 実装済みコードと、全量上書きを避ける外科的 push スクリプト `gas-surgical-push.mjs`(Apps Script API `projects.content` で live を取得→指定ファイルだけ差し替え→read-back)の設計は本ファイルの経緯どおり。ローカル `ブース制作アプリ/src` には未push作業が混在しているので `clasp push -f` は厳禁。関連: [[feedback-slides-via-pptx-drive-convert]] [[reference_gdoc_editor_command_queue]] [[feedback-gas-command-queue]]
