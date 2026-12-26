---
name: gas-cmd-folder-gets-domain-reader-by-default
description: orgiast.jp の Drive は新規フォルダに「株式会社オージャスト:閲覧者」が自動付与されるため、コマンドキューの「owner のみ」検証が落ちる。権限削除コードは classifier に止まるので user が共有を「制限付き」に変える
metadata:
  node_type: memory
  type: feedback
  originSessionId: dcc694dd-80a6-4cee-8c8c-247fe07a4676
  modified: 2026-10-03T02:11:32.506Z
---

GAS コマンドキューの `installCommandQueue()` で `DriveApp.createFolder` した `claude-<project>-cmds` フォルダには、Workspace の既定共有設定により **domain reader（株式会社オージャスト・閲覧者）が自動で付く**。「owner 以外の権限があれば throw」の検証は必ず落ちる。

**Why:** 2026-10-02 トライアル雇用契約書 GAS の setupOnce が `コマンドフォルダは所有者のみの非公開にしてください` で停止。`Drive.Permissions.remove` で外すコードを足す Edit は auto mode classifier に Permission Grant で拒否された。

**How to apply:** ① 検証は「anyone/domain 以外の user 権限が無いこと」に緩めるか、domain reader を許容する ② 既に落ちた場合は user に Drive の共有画面で「一般的なアクセス」を「制限付き」へ変更してもらう（30秒・1回限り） ③ Forms も同様に Workspace 既定でログイン必須になるので `form.setRequireLogin(false)` を setupForm に入れる（社外 Gmail の候補者が開けない）。関連: [[feedback_gas_command_queue]] [[clasp-create-overwrites-manifest-and-misplaces-claspjson]]
