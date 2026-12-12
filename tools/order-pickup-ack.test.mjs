import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCli, safeOrderId } from './order-pickup-ack.mjs';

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
