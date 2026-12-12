// verify/ の tracked / untracked の実態に合わせて ORDER-POLL-REPORT.md を訂正する。
import { readFileSync, writeFileSync } from 'node:fs';

const p = 'C:/Users/kimko/.claude/wt-order-poll-split-fix/ORDER-POLL-REPORT.md';
let s = readFileSync(p, 'utf8');

const subs = [
  [
    '| `verify/` 4本（`normalize-check.mjs` / `_probe.mjs` / `_ids.mjs` / `_apply-adjacent.mjs`） | worktree（untracked・検証用） | normalize→parse→lane の通し確認、実物 read-back 計測、ID 一覧、2ファイルへ同一本文を当てるパッチ |',
    [
      '| `verify/_probe.mjs` / `verify/_ids.mjs` | worktree（git 管理・検証用） | 実物 read-back の計測と ID 一覧（結果の再現用に commit した） |',
      '| `verify/normalize-check.mjs` / `_apply-adjacent.mjs` / `_fix-report*.mjs` | worktree（untracked・検証用） | normalize→parse→lane の通し確認、2ファイルへ同一本文を当てるパッチ、本レポートの整形 |',
    ].join('\n'),
  ],
  [
    '`verify/` は検証用スクリプト4本と一時ファイルで untracked のまま（`normalize-check.mjs` は worktree から実行可能）。',
    [
      '`verify/_probe.mjs` と `verify/_ids.mjs` は read-back の再現用に commit 済み。',
      '`verify/normalize-check.mjs`（worktree から実行できるよう絶対パス化したもの）と `_apply-adjacent.mjs`、',
      '本レポート整形用の `_fix-report*.mjs` は untracked のまま。',
      '`.tmp-before/` は `.gitignore` 対象で、ミューテーション試験用の実装コピー',
      '（抑止なし版・`lastOrderId` 版・018 バグ版とそれぞれのテスト）を残してある。',
    ].join('\n'),
  ],
];

for (const [from, to] of subs) {
  if (!s.includes(from)) throw new Error('置換対象が見つからない: ' + from.slice(0, 60));
  s = s.replace(from, to);
}
writeFileSync(p, s, 'utf8');
console.log('ORDER-POLL-REPORT.md を訂正した（' + subs.length + ' 箇所）');
