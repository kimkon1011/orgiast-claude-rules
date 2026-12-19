# meetings.mjs 設計仕様

## 概要

`meetings.mjs` は会議設定ファイル（`~/.claude/meetings-config.json`）を読み込み、フィルタリング・整形して JSON として提供するユーティリティツール。

## 設定ファイル: `~/.claude/meetings-config.json`

```json
{
  "meetings": [
    {
      "name": "daily",
      "title": "毎日朝会",
      "schedule": "0 8 * * 1-5",
      "timezone": "Asia/Tokyo",
      "description": "チームの朝会。進捗共有とタスク調整。",
      "available": true,
      "before": ["5min-warning"],
      "after": ["notify-missed"]
    }
  ]
}
```

### 各フィールド

| フィールド | 型 | 必須 | 説明 |
|---|---|---|---|
| `name` | string | ✅ | 短い識別子。プログラム内でフィルタに使う |
| `title` | string | ✅ | 人間が読める会議名 |
| `schedule` | string | ✅ | cron 形式のスケジュール文字列 |
| `timezone` | string | ❌ | タイムゾーン（省略時は Asia/Tokyo） |
| `description` | string | ❌ | 会議の説明。未設定時は `（未設定）` に自動置換 |
| `available` | boolean | ✅ | `true`=有効・定期実行対象、`false`=休止中 |
| `before` | string[] | ❌ | 会議前に実行するフック名の配列 |
| `after` | string[] | ❌ | 会議後に実行するフック名の配列 |
| `until` | string | ❌ | この日付以降は会議をスケジュールしない（ISO 8601） |

## API

### `getMeetings([filter])`

```js
const { getMeetings } = require('./meetings.mjs');

// 全件取得
getMeetings();
getMeetings({});

// available=true のみ取得
getMeetings({ available: true });

// available=false のみ取得
getMeetings({ available: false });

// 名前でフィルタ
getMeetings({ name: 'daily' });

// 複合フィルタ
getMeetings({ available: true, name: 'daily' });
```

**戻り値**: `Meeting[]` — 設定ファイルの `meetings` 配列をフィルタリングしたもの。

**注意**: 呼び出しのたびに設定ファイルを再読み込みする（`fs.readFileSync`）。設定変更を即座に反映するため。

### `validateConfig(config)`

設定ファイル全体を検証し、エラーがあれば例外を投げる。

### 内部動作

1. `getMeetings()` が呼ばれるたびに `~/.claude/meetings-config.json` を `fs.readFileSync` で読み込む
2. JSON をパースし、`meetings` 配列を取得
3. 各 meeting の `description` が undefined または空文字なら `（未設定）` に置換
4. フィルタ条件があれば適用：
   - `available` が指定されていれば、一致する `available` 値のみ
   - `name` が指定されていれば、一致する `name`（大文字小文字一致）のみ
5. フィルタ結果を返す

## CLI

```
node tools/meetings.mjs [options]
```

| オプション | 説明 |
|---|---|
| `--help` | ヘルプ表示 |
| `--available-only` | `available === true` の会議のみ表示 |
| `--name <name>` | 指定した名前の会議のみ表示 |
| `--format json` | JSON 形式で出力（配管用） |

デフォルトは人間が読める表形式で出力。

## エラーハンドリング

- 設定ファイルが存在しない → 空の meetings 配列を返す（エラーにしない）
- 設定ファイルの JSON が壊れている → 例外を投げる
- description が型不一致（非文字列）→ `（未設定）` に置換（typeof チェック）

## 利用コードへの影響

`getMeetings()` のたびに設定ファイルを再読するため、`require()` 時の古い状態を引きずらない。既存の require コードは `getMeetings()` を毎回呼び出す形になっていれば問題なし。

---

*2026-12-10 決定*