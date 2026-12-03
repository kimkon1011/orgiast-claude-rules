---
name: feedback-create-case-docs-as-seisaku
description: 見積書・実施計画書・提出フォーマットなど案件資料は seisaku-team@orgiast.jp で作成する（kim@ で作らない）
metadata:
  node_type: memory
  type: feedback
  originSessionId: 3b69a621-2d79-429f-842f-5e342c693dbe
  modified: 2026-11-04T06:38:50.808Z
---

見積書・実施計画書・ご提出フォーマット・その他の案件資料は、**seisaku-team@orgiast.jp** で作成する。オーナーが seisaku-team@ になるように作る。kim@ のアカウントや kim@ がオーナーになる経路（kim@ で開いた見積テンプレの GAS ボタン、kim@ 所有フォルダへの自動生成など）では作らない。

**Why:** 2026-11-04、C0055 ファブリカHD様の資料が kim@ 所有で自動生成されていた。そのため、seisaku-team@ で動く Claude は「Permission denied for document」で記入も名前の変更もできず、kim に共有作業を頼むことになった。kim の指示は「これから実施計画書と見積もり、その他の資料を作成する際は seisaku アカウントで作成すること。ルール化してください」。

**How to apply:**
- テンプレートのコピー、GAS ボタンの実行、Drive へのファイル作成は、すべて seisaku-team@ の認証（Drive/Sheets MCP、鍵なし経路の drive-share など）で行う。作成後は get_file_permissions を読み戻し、owner が seisaku-team@ であることを確かめてから記入に進む。
- 案件フォルダも seisaku-team@ が所有するか、seisaku-team@ に編集権限があるフォルダに作る。common.users@orgiast.jp には編集者として共有する（[[feedback-estimate-plan-follow-growi-manual]]）。
- 作成前に、案件フォルダに seisaku-team@ の書き込み権限がないとわかった場合は、kim@ で作らない。権限の問題として先に報告する。
- ファイル名と保存場所は [[feedback-estimate-plan-follow-growi-manual]] と [[feedback-case-materials-to-seisaku-folder]] に従う。

## 索引の要約
- 見積・実施計画・提出フォーマット等は owner=seisaku-team@ で作り、作成後に権限を読み戻す（2026-11-04 kim 指示）
