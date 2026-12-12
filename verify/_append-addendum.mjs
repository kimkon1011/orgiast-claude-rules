// ORDER-POLL-REPORT.md に「常設指示 取りこぼし解消」の追補を足す（1回限りの編集スクリプト）。
import { readFileSync, writeFileSync } from 'node:fs';

const p = 'C:/Users/kimko/.claude/wt-order-poll-split-fix/ORDER-POLL-REPORT.md';
let s = readFileSync(p, 'utf8');
if (s.includes('## 10. 追補')) { console.log('already applied'); process.exit(0); }

const anchor = '## 1. ブランチ・commit';
const notice = [
  '> **追補（2026-12-12）**: 本文 §5 の「018 = 40 件」は、018 の取りこぼしを直す前の値です。',
  '> その後 018 と正本の両方で `常設指示` 記法に対応し、**どちらも 41 件・本文が落ちるID 0 件**で一致しました。',
  '> 末尾の「10. 追補: 常設指示 記法の取りこぼしを解消」を参照してください。',
  '',
  anchor,
].join('\n');
s = s.replace(anchor, notice);

const kwOld = 'const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規)' + String.raw`\s` + '*)*…`;';
const kwNew = 'const KW_SRC = String.raw`(?:(?:追加|訂正|再発行|再|緊急|新規|常設)' + String.raw`\s` + '*)*…`;';

const addendum = [
  '',
  '## 10. 追補: 常設指示 記法の取りこぼしを解消（2026-12-12）',
  '',
  '§5.4 と §9-1 で「018 が `## 常設指示 X` を取りこぼし、正本 41 / 018 40 でずれる」と申し送った件を、',
  '申し送りのままにせず直した。',
  '',
  '### 直した内容',
  '',
  '両実装の `KW_SRC` のキーワード集合に `常設` を 1 語追加した（各ファイル 1 行）。',
  '',
  '```diff',
  '-' + kwOld,
  '+' + kwNew,
  '```',
  '',
  '- `tools/order-poll-standard.mjs`（正本・worktree）',
  '- `C:\\Users\\kimko\\.claude\\tools\\order-poll-018.mjs`（018 派生・リポジトリ外）',
  '',
  'テスト側も更新した。',
  '',
  '- `tools/order-poll-standard.test.mjs`: `headingOrderId` の維持ケースに',
  '  `## 常設指示 20261211-fuwa-knowledge-sheet（ふわ発、2026-12-11）` を追加',
  '- `C:\\Users\\kimko\\.claude\\tools\\order-poll-018-normalize-regression.test.mjs`: 同じケースを追加し、',
  '  実物スナップショットの期待件数を 40 → 41 に更新（理由をコメントで明記）',
  '',
  '### 検証（すべて実測）',
  '',
  '```',
  '$ node --test tools/order-poll-standard.test.mjs',
  'ℹ tests 36 / pass 36 / fail 0',
  '',
  '$ node C:/Users/kimko/.claude/tools/order-poll-018-normalize-regression.test.mjs',
  '  ✅ headingOrderId: ## 常設指示 20261211-fuwa-knowledge-sheet（ふわ発、2026-12-...',
  '  ✅ 実物スナップショット: 総指示ID数=41',
  '  実物スナップショット: 総指示ID数: 41 / 本文が落ちるID: 0 ✅',
  '結果: ✅ 全テスト通過',
  '',
  '$ node verify/normalize-check.mjs                 # 正本',
  'count=41',
  '総指示ID数: 41 / 本文が落ちるID: 0',
  '',
  '$ node verify/normalize-check.mjs C:/Users/kimko/.claude/tools/order-poll-018.mjs   # 018 派生',
  'count=41',
  '総指示ID数: 41 / 本文が落ちるID: 0',
  '```',
  '',
  '正本と 018 派生が **41 件で一致**し、本文が落ちるIDは両方 0 件。§9-1 の申し送りは解消済み。',
  '',
  '### verify/normalize-check.mjs について',
  '',
  'もとの `verify/normalize-check.mjs`（`gb-reports/order-018-20261209-2240-018-standard-poller/verify/`）は',
  '`../prompt.txt`（指示 2 件分）を読む作りで、その場所でしか動かない（その場で実行した結果は `count=2`・エラーなし）。',
  'worktree 側の `verify/normalize-check.mjs` は、配置場所から実装パスと入力パスを引数で選べる形にし、',
  '実物スナップショットを既定にして上の結果を取った。',
  '',
].join('\n');

writeFileSync(p, s + addendum, 'utf8');
console.log('追補を追加しました');
