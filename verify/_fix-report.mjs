// ORDER-POLL-REPORT.md の実データ（verify/ の列挙・diff --stat・normalize-check の補足）を最新化する。
import { readFileSync, writeFileSync } from 'node:fs';

const p = 'C:/Users/kimko/.claude/wt-order-poll-split-fix/ORDER-POLL-REPORT.md';
let s = readFileSync(p, 'utf8');

const subs = [
  [
    '| `verify/_probe.mjs` / `verify/_apply-adjacent.mjs` | worktree（untracked・検証用） | 実物 read-back 計測、2ファイルへ同一本文を当てるパッチ |',
    '| `verify/` 4本（`normalize-check.mjs` / `_probe.mjs` / `_ids.mjs` / `_apply-adjacent.mjs`） | worktree（untracked・検証用） | normalize→parse→lane の通し確認、実物 read-back 計測、ID 一覧、2ファイルへ同一本文を当てるパッチ |',
  ],
  [
    'エラーなし・2 件とも本文長あり。',
    [
      'エラーなし・2 件とも本文長あり。',
      '',
      'worktree 側の `verify/normalize-check.mjs` は、元が相対パス前提（`../prompt.txt`）で worktree からは動かなかったため、',
      '入力 `prompt.txt` と 018 実装を絶対パスで固定した。worktree から `node verify/normalize-check.mjs` を実行しても',
      '同じ `count=2`・同じ 2 件（bodyLen 793 / 1010）になることを実測済み。',
    ].join('\n'),
  ],
  [
    [
      ' DONE.txt                           |   7 ++',
      ' ORDER-POLL-REPORT.md               | (本ファイル)',
      ' tools/order-poll-standard.mjs      |  45 +++++++++++++',
      ' tools/order-poll-standard.test.mjs | 113 +++++++++++++++++++++++++++++-',
    ].join('\n'),
    [
      ' DONE.txt                           |  18 +++',
      ' ORDER-POLL-REPORT.md               | 262 +++++++++++++++++++++++++++++++++++++',
      ' tools/order-poll-standard.mjs      |  45 +++++++',
      ' tools/order-poll-standard.test.mjs | 117 ++++++++++++++++-',
      ' 4 files changed, 441 insertions(+), 1 deletion(-)',
    ].join('\n'),
  ],
  [
    '`verify/` は検証用スクリプト（`_probe.mjs` / `_apply-adjacent.mjs`）と一時ファイルで untracked のまま。',
    '`verify/` は検証用スクリプト4本と一時ファイルで untracked のまま（`normalize-check.mjs` は worktree から実行可能）。',
  ],
];

for (const [from, to] of subs) {
  if (!s.includes(from)) throw new Error('置換対象が見つからない: ' + from.slice(0, 60));
  s = s.replace(from, to);
}
writeFileSync(p, s, 'utf8');
console.log('ORDER-POLL-REPORT.md を更新した（' + subs.length + ' 箇所）');
