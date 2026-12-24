import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compare, main } from './board-migration-count.mjs';

const row = (id, source = '正本から移行') => [id, '', '', '', '', source];
const master = '> 【作戦ボードへ移行済み（2026-12-22）】タブ R-001（URL）\r\n> 【作戦ボード振り分け】R-002\n';

function run(t, rows, args) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-count-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'RULES-MASTER.md'), master);
  fs.writeFileSync(path.join(root, '決まり.json'), JSON.stringify([row('見出し'), ...rows]));
  let output;
  const status = main(args, { root, dir: root, log: s => { output = s; } });
  return { status, output };
}

test('一致は exit 0、JSONで件数と差分を返す', t => {
  const { status, output } = run(t, [row('R-001')], ['--json']);
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(output), { masterCount: 1, boardCount: 1, masterOnly: [], boardOnly: [] });
});

test('同数でも片側だけの番号をそれぞれ表示して exit 2', t => {
  const { status, output } = run(t, [row('R-002')], []);
  assert.equal(status, 2);
  assert.match(output, /正本のみ: R-001/);
  assert.match(output, /ボードのみ: R-002/);
});

test('番号集合が同じでも行数が異なれば exit 2', t => {
  assert.equal(run(t, [row('R-001'), row('R-001')], []).status, 2);
});

test('列Fは移行元（正本）と「移行」の両方を要求し、除外語を優先する', () => {
  const result = compare(master, [[], row('R-001'), row('R-002', 'RULES-MASTER「## 旧節」→ 2026-12-15 移行'),
    row('R-003', '正本から移行ではない'), row('R-004', '新規 → 移行'), row('R-005', '移行'), ['R-006']]);
  assert.deepEqual(result, { masterCount: 1, boardCount: 2, masterOnly: [], boardOnly: ['R-002'] });
});
