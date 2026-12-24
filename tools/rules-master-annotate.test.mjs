import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { annotate, main } from './rules-master-annotate.mjs';

const entry = { line: 1, title: ' 節 ', date: '2026-12-22', kind: 'moved', r: 'R-045' };
const moved = '> 【作戦ボードへ移行済み（2026-12-22）】この節の正は作戦ボード「決まり」タブ R-045（https://docs.google.com/spreadsheets/d/1RbRvchDbqTPNemTAArDcOVbCZNNaBnlTFTrsrjp06wU/edit）。直す・足すときはボードだけを直し、この節は書き換えない。食い違えばボードが正。下の本文は移行時点の写しで、移行がすべて終わるまで参照用に残す。';
const wiki = '> 【作戦ボード振り分け（2026-12-22）】この節は手順・操作の記録のため Wiki（portable-knowhow）へ移す対象。AIの振る舞いのルールとしては使わない。ルールは作戦ボード「決まり」タブが正。';
const note = '> 【作戦ボード振り分け（2026-12-22）】この節は古い・一回きり・索引・重複のため注記のみ。新しい判断の根拠に使わない。ルールは作戦ボード「決まり」タブが正。';

test('元の行番号で3種類を挿入し、空行・改行・末尾を保つ', () => {
  const result = annotate('## 節  \r\n\r\n本文\r\n## 手順\n記録\n## 索引', [
    entry, { ...entry, line: 4, title: '手順', kind: 'wiki' }, { ...entry, line: 6, title: '索引', kind: 'note' },
  ]);
  assert.deepEqual(result, { applied: 3, skipped: 0, errors: [],
    text: `## 節  \r\n\r\n${moved}\r\n本文\r\n## 手順\n${wiki}\n記録\n## 索引\r\n${note}` });
});

test('同じ入力項目の重複と再適用を抑止し、子節の注記も検出する', () => {
  const first = annotate('## 節\n本文', [entry, entry]);
  assert.equal(first.skipped, 1);
  assert.deepEqual(annotate(first.text, [entry]), { ...first, applied: 0 });
  const source = `## 節\n### 子\n${wiki}\n## 節\n`;
  assert.deepEqual(annotate(source, [entry, { ...entry, line: 4 }]),
    { text: source + moved + '\n', applied: 1, skipped: 1, errors: [] });
});

test('本文、コード内の見出し、R番号なしはエラー', () => {
  const result = annotate('## 節\n本文\n~~~\n## 節\n~~~', [
    { ...entry, line: 2 }, { ...entry, line: 4 }, { ...entry, r: undefined },
  ]);
  assert.equal(result.errors.length, 3);
  assert.equal(result.applied, 0);
});

for (const flag of ['--dry-run', '--no-index', '']) {
  test(`title 不一致でも続行し exit 2、書き込みと索引更新を確認 ${flag}`, t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'annotate-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const file = path.join(root, 'RULES-MASTER.md');
    const map = path.join(root, 'map.json');
    fs.writeFileSync(file, '## 節\n本文');
    fs.writeFileSync(map, JSON.stringify([{ ...entry, title: '別' }, entry]));
    const calls = [];
    let result;
    assert.equal(main(['--map', map, ...flag ? [flag] : []], {
      root, log: s => { result = JSON.parse(s); }, run: (...args) => calls.push(args),
    }), 2);
    assert.equal(result.applied, 1);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].message, /title/);
    assert.equal(fs.readFileSync(file, 'utf8'), flag === '--dry-run' ? '## 節\n本文' : `## 節\n${moved}\n本文`);
    assert.deepEqual(calls, flag ? [] : [[process.execPath, ['tools/rules-index.mjs', '--write'], { cwd: root, windowsHide: true }]]);
  });
}
