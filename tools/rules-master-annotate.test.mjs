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
  assert.deepEqual(result, { applied: 3, replaced: 0, skipped: 0, errors: [],
    text: `## 節  \r\n\r\n${moved}\r\n本文\r\n## 手順\n${wiki}\n記録\n## 索引\r\n${note}` });
});

test('同じ入力項目の重複と再適用を抑止し、子節の注記は親節に影響しない', () => {
  const first = annotate('## 節\n本文', [entry, entry]);
  assert.equal(first.skipped, 1);
  assert.deepEqual(annotate(first.text, [entry]), { ...first, applied: 0 });
  const source = `## 節\n### 子\n${wiki}\n## 節\n`;
  assert.deepEqual(annotate(source, [entry, { ...entry, line: 4 }]),
    { text: `## 節\n${moved}\n### 子\n${wiki}\n## 節\n${moved}\n`, applied: 2, replaced: 0, skipped: 0, errors: [] });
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

const old = moved.replace('R-045', 'R-094');
const replacement = { ...entry, replaces: 'R-094' };

test('コード内の見出しと注記を無視し、置換行の改行と末尾を保持する', () => {
  const prefix = `## 節\n~~~\n### 例\n${old}\n${moved}\n~~~\n`;
  assert.equal(annotate(prefix, [entry]).applied, 1);
  for (const suffix of ['', '\r\n本文', '\r本文', '\n本文']) {
    const result = annotate(prefix + old + suffix, [replacement, replacement]);
    assert.deepEqual(result, { text: prefix + moved + suffix, applied: 0, replaced: 1, skipped: 1, errors: [] });
    assert.deepEqual(annotate(result.text, [replacement]), { ...result, replaced: 0 });
  }
});

test('対象がない、子節だけ、番号の前方一致、振り分け、複数行は置換エラー', () => {
  for (const body of ['本文', `### 子\n${old}`, old.replace('R-094', 'R-0940'), wiki + ' R-094', `${old}\n${old}`]) {
    const source = '## 節\n' + body;
    const result = annotate(source, [replacement]);
    assert.equal(result.errors.length, 1);
    assert.equal(result.text, source);
    assert.equal(result.replaced, 0);
  }
});

test('replaces の形式と kind を検証する', () => {
  const entries = ['', null, 94, 'R-1a'].map(replaces => ({ ...entry, replaces }));
  entries.push({ ...replacement, kind: 'wiki' }, { ...replacement, kind: 'note' });
  const result = annotate(`## 節\n${old}`, entries);
  assert.equal(result.errors.length, entries.length);
  assert.equal(result.replaced, 0);
});

test('挿入と置換を元の行番号で処理し、別々に数える', () => {
  const result = annotate(`## 節\n### 子\n${old}`, [entry, { ...replacement, line: 2, title: '子' }]);
  assert.deepEqual(result, { text: `## 節\n${moved}\n### 子\n${moved}`, applied: 1, replaced: 1, skipped: 0, errors: [] });
});

test('置換だけでも書き込みと索引更新を行う', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'annotate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'RULES-MASTER.md');
  const map = path.join(root, 'map.json');
  fs.writeFileSync(file, `## 節\n${old}`);
  fs.writeFileSync(map, JSON.stringify([replacement]));
  const calls = [];
  assert.equal(main(['--map', map], { root, run: (...args) => calls.push(args), log() {} }), 0);
  assert.equal(fs.readFileSync(file, 'utf8'), `## 節\n${moved}`);
  assert.deepEqual(calls, [[process.execPath, ['tools/rules-index.mjs', '--write'], { cwd: root, windowsHide: true }]]);
});
