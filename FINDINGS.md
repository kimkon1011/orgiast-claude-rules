# Claude Pace ホスト名正規化 — 事実確認

## 確認日時
2026-11-29

## 1. latest.json の二重計上

`reports/claude-pace/latest.json` の `pcs` 配列（131〜275行）において、以下のPCが短い番号（measured=false）と長い名前（measured=true）の両方で出現している：

| short host | measured | long host | measured | 摘要 |
|---|---|---|---|---|
| `"000"` (L133) | false | `"000KimPC"` (L214) | true | `reason: "Drive に pace-*.jsonl が無い"` |
| `"004"` (L142) | false | `"004minpaku"` (L222) | true | 同上 |
| `"008"` (L169) | false | `"008XPS8300"` (L231) | true | 同上 |
| `"011"` (L187) | false | `"011NEXT"` (L240) | true | 同上 |
| `"014"` (L178) | false | `"014DELL"` (L249) | true | 同上 |
| `"015"` (L151) | false | `"015CAFE"` (L258) | true | 同上 |
| `"999"` (L205) | false | `"999genba"` (L267) | true | 同上 |

合計 **7台のPC** が二重計上。confirmed.

## 2. コード上の原因

### 2a. `loadPaceSnapshots()` (claude-pace-report.mjs:414-478)

- L438-441: Drive 上のファイル名 `pace-000KimPC.jsonl` から `host = "000KimPC"` を取り出す（正規化なし）
- L421-423: `expectedHosts` は config 由来の短い番号 `["000", "004", ...]`
- L455-458: `expectedHosts` の各要素 `h` について `seenHosts.has(h)` をチェック → `"000"` は `seenHosts` に存在しない（なぜなら `"000KimPC"` が入っているだけだから） → 全件 missingHosts に追加

### 2b. `buildReport()` (claude-pace-report.mjs:207-399)

- L232-245: missingHosts（host=`"000"`）と snapshots（host=`"000KimPC"`）の両方が `hostAccounts` に入る → `pcs` 配列に2行できる
- L237: 各 host について `snapshots.filter(s => s.host === host)` → host=`"000"` は snapshots にマッチせず measured=false、host=`"000KimPC"` は measured=true

### 2c. `normalizePaceHost()` は既存（claude-pace.mjs:268-273）

```javascript
export function normalizePaceHost(x) {
  const s = String(x ?? '').trim();
  const m = /^(\d{3})/.exec(s);
  return m ? m[1] : s;
}
```

`shouldReport()` (claude-pace-report.mjs:98-118) と `resolveAccountForHost()` (claude-pace.mjs:284-288) では既に使われているが、`loadPaceSnapshots()` と `buildReport()` の突き合わせでは使われていない。これが二重計上の直接原因。

## 3. 対策

`loadPaceSnapshots()` 内で以下の正規化を入れる：
1. `seenHosts` に追加する前にホスト名を正規化する（`normalizePaceHost(host)`）
2. `lastSeenMap` のキーも正規化する
3. 正規化により同じ識別子のファイルが複数見つかった場合、最新の `ts` を持つものを採用する

`buildReport()` 内の `pcs` 配列構築でも：
4. snapshots の host を正規化して突き合わせる
5. 同じ識別子に複数の snapshot がある場合、最新のものを採用する
6. 実際に見つかったファイル名（元のホスト名）も保持する