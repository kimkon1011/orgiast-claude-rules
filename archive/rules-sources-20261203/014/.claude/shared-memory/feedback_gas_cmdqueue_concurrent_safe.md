---
name: feedback-gas-cmdqueue-concurrent-safe
description: GAS コマンドキュー processCommandQueue が長時間 cmd で重複実行 → LockService + 即時 trash の二重防御が必須
metadata: 
  node_type: memory
  type: feedback
  originSessionId: f4748d69-fba3-4ec3-8b97-c9c513a5987f
---

# コマンドキュー processCommandQueue は LockService + 即時 trash で並走防止

**ルール**: 全 GAS コマンドキュー実装で、processCommandQueue の冒頭に `LockService.getScriptLock().tryLock(0)` で並走シャットアウト、各 cmd ファイルは payload 読み込み直後に `setTrashed(true)` する。重い処理を後ろに置くと「読込 → trash → 実行」になり、次のトリガー発火が同じ cmd を拾えなくなる。

**Why**: 2026-06-05 ブース制作アプリで C0010 のアイテムリスト生成 1 クリックに対し Claude生成物シートに 12 行重複登録された。原因:
- 各 cmd の中身が Manual fetch (429 retry あり) + Claude API + Sheet 書込で 5 分超かかる
- time-based trigger は 1 分ごと発火
- 旧コードは `f.setTrashed(true)` を結果書き戻し後（処理の最後）に行っていた → 4 分間ファイルが残り、次のトリガー 4 回が同じ cmd を拾って並列実行 → 結果も 4-5 回書き戻し
- LockService も無かったので並走完全防がれず

**How to apply**:
```js
function processCommandQueue() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) {
    console.log('another invocation is running, skip');
    return;
  }
  try {
    const folder = DriveApp.getFolderById(CMD_FOLDER_ID);
    const files = folder.getFiles();
    while (files.hasNext()) {
      const f = files.next();
      if (f.getName().indexOf('cmd_') !== 0) continue;
      const uniq = f.getName().replace(/^cmd_/, '').replace(/\.json$/i, '');
      // ★読み込み直後に trash（処理が長くても次のトリガーで再実行されない）
      const dataStr = f.getBlob().getDataAsString();
      try { f.setTrashed(true); } catch (e) {}
      // ...parse, execute, write result...
    }
  } finally {
    lock.releaseLock();
  }
}
```

- `tryLock(0)` = 待たない (0ms タイムアウト)。既走中なら即座 return
- `LockService.getScriptLock()` はスクリプト全体ロック (= 同じ script 全関数の並走防止)。ユーザー単位/案件単位の細かいロックが欲しければ `LockService.getUserLock()` or 自前の Properties ベース mutex
- trash 直後でも `f.getBlob()` リファレンスは保持されているので読込可能、ただし読込を trash の前に終わらせる方が安全

**重複データの後処理**: dedupe ヘルパーを必ず用意。キー = (caseId, artifactType) で最新 timestamp 1 行だけ keep。
```js
// MasterWriteBack_dedupe pattern
const latest = {};
data.forEach((row, i) => {
  const key = row[0] + '|' + row[3];
  const ts = row[6] instanceof Date ? row[6].getTime() : 0;
  if (!latest[key] || latest[key].ts < ts) latest[key] = { idx: i, ts };
});
```

**Related**:
- [[feedback-gas-command-queue]] — コマンドキュー方式の元ルール
- [[project-booth-master-integration]] — 実適用例
