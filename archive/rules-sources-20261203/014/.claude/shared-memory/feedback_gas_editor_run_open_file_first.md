---
name: feedback-gas-editor-run-open-file-first
description: GAS関数をWebエディタから▶実行依頼するときは、関数のある.gsファイルを先に開かせる手順を必ず書く
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 9889011a-4299-4a6e-9d7a-e37a84395dc7
---

GAS 関数を Apps Script Web エディタから ▶実行 してもらう依頼では、**必ず「左のファイル一覧で対象 .gs ファイルを開く」step を明示**する。

**Why:** Apps Script エディタの関数選択プルダウンは**現在開いている .gs ファイル内の関数しか表示しない**。`clasp push` で関数を追加しても、user が別ファイル（例 `task工数取得.gs`）を開いたままだと追加関数がプルダウンに出ず「実行する関数が無い」で詰まる。2026-06-29、見積テンプレ bound script に `applyDedupeCustomerDB` を push 後 ▶実行 依頼したが、ファイルを開く step を省いたため user が `ImportTaskCost` しか出ないプルダウンで詰まり二度手間になった。kim から「毎回ちゃんと説明して、二度手間にならないように、ONBOARDINGにも反映して」と指示。

**How to apply:** GAS ▶実行 依頼の手順テンプレ＝(1)直リンクURL(`/a/orgiast.jp/`形式)で開く →(2)**左ファイル一覧で対象 .gs をクリック（ファイル名明示）**→(3)関数プルダウンで対象関数名を完全コピペ指定 →(4)実行＋初回OAuth許可 →(5)実行ログの具体文字列で完了判定。push直後に出ない時はエディタreloadを先回りで書く。ONBOARDING §1.5.2-GAS に収録。[[feedback-user-handoff-step-detail]] / [[feedback-gas-claude-execution]] / [[feedback-orgiast-bound-scripts-clasp]] と併せて適用。
