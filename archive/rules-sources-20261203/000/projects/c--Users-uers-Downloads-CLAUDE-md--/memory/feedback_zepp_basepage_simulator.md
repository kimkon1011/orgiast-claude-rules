---
name: feedback-zepp-basepage-simulator
description: "Zepp OS Simulator では @zeppos/zml の BasePage を使うとシミュレータ起動失敗。素の Page({...}) で実装する"
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 853094d4-3ffc-4a66-b1f2-90bb9c1f190f
---

Zepp OS Simulator (Bip 6 v1.1.0 等) で `Page(BasePage({...}))` を使うと、シミュレータでアプリ起動時に下記エラーで落ちる:

```
Mini Program Error TypeError: value has no property
at <anonymous> (page/home/index.page.js:208)   ← BasePage の messaging mixin 初期化
at forEach (native)
at handle (page/home/index.page.js:65)         ← mixin handler iteration
```

**Why:** BasePage は `messaging` 機能（スマホとの BLE 通信）を `h.use(...)` で mixin 登録するが、その mixin 内で `new c().getValue('_$mgr$_')[__$$module$$__.id] = {}` を実行する。`_$mgr$_` はスマホ接続が確立されたときだけ scopedGlobals にセットされるため、シミュレータ（BLE 無し）では undefined になり、`undefined.something = {}` で TypeError。

**How to apply:** Zepp OS Watch アプリを **シミュレータでテストする予定があるなら、page は素の `Page({...})` で書く**。`this.request()` も使えなくなるが、シミュレータでは BLE 経由のスマホ通信そのものが動かないので失っても問題なし。実機検証時に必要なら、`hasMessaging` のような分岐を入れて切り替える。

由来: 2026-05-25 [[project-orgiast-watch]] でシミュレータ立ち上げ時に踏んで、約3時間調査して特定。最初 BasePage の便利機能（this.request → app-side fetch）を使いたかったが、シミュレータ起動すら通らない罠。
