---
name: platform-windows-child-process-uri-delivery
description: Windows で cmd.exe 経由に引数を渡すと & で切れ、spawn イベントは「配送完了」を意味しない（2つ重なると静かに何も起きない）
metadata:
  type: project
---

Node から `spawn('cmd.exe', ['/c', cli, '--flag', value])` で外部 CLI を叩く時に**独立して**成立する2つの罠。2026-09-04 に `tools/next-session-launch.mjs` の vscode-ext 経路で両方が同時に踏まれ、「起動しました」と exit 0 を返しながら実際には何も起きない状態になっていた（PR #256）。

**罠1: 未引用の `&` は cmd.exe がコマンド区切りとして食う。** Node の spawn は引数が `&` を含むだけでは引用しない（引用の判定はスペース・タブ・空文字のみ）。URL のクエリ (`?a=1&b=2&c=3`) を渡すと最初の `&` で切れ、残りが別コマンド扱いで `'b' is not recognized as an internal or external command` になる。**先頭パラメータだけ届くので「一応動いているように見える」のが最悪**。正解は `cmd /c "..."` の一枚文字列にして値を引用符で包み、`windowsVerbatimArguments: true` で Node の再クォートを止める:
`args: ['/c', `""${cli}" --flag "${value}""`]`

**罠2: `'spawn'` イベントは「プロセスを作った」だけ。** `code.cmd` → `Code.exe` のように「起動中のインスタンスへ IPC で渡してから終わる」型の CLI では、`child.once('spawn', resolve)` で満足して親が抜けると配送前に死ぬ。`'exit'` まで待つ（固まった時のため上限タイマー付き）。同じ関数内の別ヘルパーが exit を待っているのに1箇所だけ spawn 待ちだった、という形で混ざりやすい。

**切り分けの型**: `stdio: 'ignore'` だと両方とも無症状になる。疑ったら同じ step を `stdio: ['ignore','pipe','pipe']` で exit まで待って叩き直し、**受け側のログに副作用が出るか**で判定する（この件では VSCode の `%APPDATA%\Code\logs\<最新>\ptyhost.log` に端末起動行が出るか。渡したパラメータが効いた証拠として exe 名の大小まで見た）。`_doActivateExtension` のような**活性化ログは1ウィンドウにつき初回しか出ない**ので「ログが増えない=届いていない」と読むと誤診する。

関連: [[feedback_verify_with_real_data]] / [[feedback_exit0_is_not_success]]
