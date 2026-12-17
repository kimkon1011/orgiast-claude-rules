import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectAck, runCli, safeOrderId } from './order-pickup-ack.mjs';

test('作業フォルダとstateからlaunched・done・executedを出力する', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'order-pickup-ack-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const reports = path.join(root, 'gb-reports');
  const state = path.join(root, 'state');
  const id = '20261212-1050-014-human-ask-all-incidents';
  const work = path.join(reports, `order-014-${safeOrderId(id)}`);
  fs.mkdirSync(work, { recursive: true });
  fs.writeFileSync(path.join(work, 'DONE.txt'), 'done\n');
  fs.mkdirSync(state, { recursive: true });
  fs.writeFileSync(path.join(state, 'executed-order-ids-014.json'), JSON.stringify([id, 'array-id']));
  fs.writeFileSync(path.join(state, 'failed-order-ids-014.json'), JSON.stringify({ 'failed-id': true }));
  const out = path.join(root, 'ack.json');
  await runCli(['--pc', '014', '--gb-reports', reports, '--state-dirs', state, '--out', out]);
  const ack = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(ack.launched, [safeOrderId(id)]);
  assert.deepEqual(ack.done, [safeOrderId(id)]);
  assert.deepEqual(ack.executed, [id, 'array-id', 'failed-id'].sort());
});

test('doneAt は安全IDごとの DONE.txt 更新時刻、lastDoneAt は最大値または null', t => {
  const gbReports = fs.mkdtempSync(path.join(os.tmpdir(), 'ack-time-'));
  t.after(() => fs.rmSync(gbReports, { recursive: true, force: true }));
  const collect = () => collectAck({ pc: '014', gbReports, stateDirs: [] });
  assert.deepEqual(collect().doneAt, {});
  assert.equal(collect().lastDoneAt, null);
  const expected = { a_new: '2026-12-15T01:30:00.000Z', b_old: '2026-12-14T12:00:00.000Z' };
  for (const [id, iso] of Object.entries(expected)) {
    const file = path.join(gbReports, `order-014-${id}`, 'DONE.txt');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'done');
    fs.utimesSync(file, new Date(iso), new Date(iso));
  }
  const ack = collect();
  assert.deepEqual(ack.doneAt, expected);
  assert.equal(ack.lastDoneAt, expected.a_new);
});

test('既定の3ディレクトリを集計し、--state-dirs 指定時は指定先だけを使う', async t => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ack-profile-'));
  const original = process.env.USERPROFILE;
  t.after(() => {
    if (original === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = original;
  });
  process.env.USERPROFILE = profile;
  const dirs = ['state/order-poll', 'tools/order-poll-state', 'tools'].map(d => path.join(profile, '.claude', d));
  for (const [i, dir] of dirs.entries()) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'executed-order-ids-014.json'), JSON.stringify([`id-${i}`]));
  }
  assert.deepEqual((await runCli(['--pc', '014'])).executed, ['id-0', 'id-1', 'id-2']);
  assert.deepEqual((await runCli(['--pc', '014', '--state-dirs', dirs[1]])).executed, ['id-1']);
});
