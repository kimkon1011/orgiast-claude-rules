---
name: lnb-share-default-viewers
description: L&B様へ資料を共有するときは saikusa@/miyazaki@/kobayashi@lnb-co.net の3名に閲覧権限を付ける（kim 2026-11-19）。seisaku-team からの社外共有は 403 で不可
metadata:
  node_type: memory
  type: feedback
  originSessionId: 1324c1dc-67f2-4494-aa77-3a385384ca0f
  modified: 2026-11-20T11:25:25.953Z
---

L&B様へ共有する資料には、次の3アドレスに **閲覧者** で権限を付ける（基本は閲覧。編集は指示があるときだけ）。
- saikusa@lnb-co.net（七種社長）
- miyazaki@lnb-co.net
- kobayashi@lnb-co.net

**Why:** kim 2026-11-19「様へ共有するときこのアドレスも権限追加して。基本は閲覧。」

**更新 2026-11-20:** seisaku-team@ 所有ファイルを Drive MCP share_file で3名に writer 共有したら成功（get_file_permissions で3名を読み戻し確認）。11/19 の 403 は恒常ではない → まず share_file を試し、403 の時だけ kim@ の画面操作にする。確認事項シート（双方記入）は編集者で共有（kim 承認済み）。

**How to apply:** 社内用（事前整理 Doc 等）は共有しない。seisaku-team@ からの社外共有は Drive MCP share_file・tools/drive-share.mjs とも 403（2026-11-19 実測）。kim@ の gws は calendar-only。社外共有は kim@ の画面操作で行う（右上「共有」→3アドレスを貼り「閲覧者」→送信）。関連 [[lnb-saikusa-overview-deck]]
