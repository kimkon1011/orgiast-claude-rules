---
name: feedback-drive-default-folder
description: Claude が Drive MCP で作る新規ファイル/フォルダは、指定がなければ標準フォルダ「作業ファイル」直下に作る。移動は kim の UI ドラッグのみ
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 2068df16-a93f-4c2a-8f4d-ac6e86387fad
---

Claude Code が Drive MCP `create_file` で作るファイル/フォルダは、**特に指定がなければ標準フォルダ「作業ファイル」（Folder ID `1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si`、kim マイドライブ内）直下に `parentId` 指定して作る**。

**Why:** 2026-07-06 kim 指示「Claude が作る Drive データは作業ファイルに統一、ONBOARDINGにも反映、過去分も移動可否チェック」。Claude 作成ファイルが Drive 各所に散らばると管理不能になるため。

**How to apply:**
- 新規 `create_file` は `parentId: "1uA0J3kPfL7O5t0Ro1jSfi2xDEJE-Y0si"` をデフォルトにする
- 例外（機能上の置き場が固定）: GAS コマンドキュー `claude-*-cmds`、freee 仕訳 CSV フォルダ、`社内マニュアル_NotebookLM連携`、顧問ミーティング等の既存自動化フォルダ、担当引き継ぎ用など目的特化フォルダ
- **copy_file を「移動」の代用にしない（禁止）**: copy は新IDの複製を作り、削除ツールも無いため重複が残り、ID参照する自動化と実体がズレる（最悪状態）
- **実際の移動は kim が Drive UI でドラッグ**: UI 移動は ID 保持（親だけ変わる、直接付与の共有も保持）。ただし親から「継承」していた共有権限は移動で外れる → 移動前に `get_file_permissions` で SA/メンバー共有が直接付与か確認、継承のみなら先に直接付与
- **絶対に動かさない**: weekly-bot が ID 参照する 顧問ミーティング(`1jRWIR-…`)/freee仕訳CSV(`1c3XZM…`)フォルダの中身、SHEET_* 各シート（100億計画/営業進捗/問合せ/案件一覧/年間予算/アシスタント/社員名簿）、GAS `claude-*-cmds`、bound script 付き Sheet、`社内マニュアル_NotebookLM連携`(`1LMRI2…`)、秘書PC(`16S-NY…`)、他人所有ファイル。整理メリット < 事故リスク
- **マイドライブ⇔共有ドライブ跨ぎ移動は禁止**: ID保持でも owner が組織に移り権限がメンバーシップ支配に変わる → SA閲覧が silent に切れる
- 移動後は Claude が `get_file_metadata` で read-back（ID不変+parentId更新）+ 参照自動化を1回手動発火して成功確認

**動かしてよい判定**: MEMORY・GitHub Variables・GASソース・各repo を grep してその ID がヒットしない Claude 製の一時成果物/レポート/下書きのみ。1件でもヒットしたら動かさない。

反映先: ONBOARDING.md §2.9（GitHub kimkon1011/orgiast-claude-rules commit 8d292c0 同期済）。関連: [[project-orgiast-onboarding-guide]]

## 索引の要約
- [[feedback_no_drive_file_deletion]] [[feedback_drive_doc_strips_html_tags]]
