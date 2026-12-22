import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compare, main } from './board-migration-count.mjs';

const row = (id, source = '正本から移行') => [id, '', '', '', '', source];
const master = '> 【作戦ボードへ移行済み（2026-12-22）】タブ R-001（URL）\r\n> 【作戦ボード振り分け】R-002\n';

function run(t, rows, args, text = master) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-count-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'RULES-MASTER.md'), text);
  fs.writeFileSync(path.join(root, '決まり.json'), JSON.stringify([row('見出し'), ...rows]));
  let output;
  const status = main(args, { root, dir: root, log: s => { output = s; } });
  return { status, output };
}

test('一致は exit 0、JSONで件数と差分を返す', t => {
  const { status, output } = run(t, [row('R-001')], ['--json']);
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(output), { masterCount: 1, masterUnique: 1, duplicates: {}, withdrawn: [], boardCount: 1, masterOnly: [], boardOnly: [] });
});

test('同数でも片側だけの番号をそれぞれ表示して exit 2', t => {
  const { status, output } = run(t, [row('R-002')], []);
  assert.equal(status, 2);
  assert.match(output, /正本のみ: R-001/);
  assert.match(output, /ボードのみ: R-002/);
});

test('ボードの行数が異なっても番号集合が同じなら exit 0', t => {
  assert.equal(run(t, [row('R-001'), row('R-001')], []).status, 0);
});

test('列Fは移行元（正本）と「移行」の両方を要求し、除外語を優先する', () => {
  const result = compare(master, [[], row('R-001'), row('R-002', 'RULES-MASTER「## 旧節」→ 2026-12-15 移行'),
    row('R-003', '正本から移行ではない'), row('R-004', '新規 → 移行'), row('R-005', '移行'), ['R-006']]);
  assert.deepEqual(result, { masterCount: 1, masterUnique: 1, duplicates: {}, withdrawn: [], boardCount: 2, masterOnly: [], boardOnly: ['R-002'] });
});

test('入れ子の見出し名にある新規・移行・移行元を判定に使わない', () => {
  const result = compare('', [[],
    row('R-199', '正本 RULES-MASTER『2.9 Google Drive 運用ルール — 新規は「作業ファイル」統一』（行9010）から移行 2026-12-22'),
    row('R-286', 'RULES-MASTER「『例』新規」から移行'),
    row('R-003', 'RULES-MASTER「### 前倒し」→ 2026-12-15 移行'),
    row('R-004', '新設 2026-12-15（正本 RULES-MASTER からの移行ではない）'),
    row('R-005', '正本「移行」'), row('R-006', '『正本』から移行'),
    row('R-007', '正本「節」から移行 新規')]);
  assert.deepEqual(result.boardOnly, ['R-003', 'R-199', 'R-286']);
});

test('取下げを分離し、複数節の同じ番号は種類数と重複回数に反映して exit 0', t => {
  const rows = [row('R-001'), row('R-002', '取下げ 正本から移行'), row('R-003', '取下げ')];
  const text = master.repeat(3);
  const result = compare(text, [[], ...rows]);
  assert.deepEqual(result, { masterCount: 3, masterUnique: 1, duplicates: { 'R-001': 3 },
    boardCount: 1, withdrawn: ['R-002', 'R-003'], masterOnly: [], boardOnly: [] });
  const { status, output } = run(t, rows, [], text);
  assert.equal(status, 0);
  assert.match(output, /1種類/);
  assert.match(output, /取下げ: R-002, R-003/);
  assert.match(output, /重複: R-001（3回）/);
});

test('片側だけに差分があっても exit 2', t => {
  assert.equal(run(t, [], []).status, 2);
  assert.equal(run(t, [row('R-001'), row('R-002')], []).status, 2);
});
