import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { liveDependencies } from './send-ledger-adapters.mjs';
import { driveDeps } from '../order-pickup-watch.mjs';

const cfg = { hostPC: '014', folderName: 'send-ledger' };
const state = { pendingCandidates: [], items: {} };
const now = '2026-12-16T04:00:00Z';
async function fixture(t, host, drive = () => assert.fail('unexpected Drive API')) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-shared-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, 'local'), reports = path.join(home, 'gb-reports');
  const deps = await liveDependencies({ home, dir, cfg }, { reports, checkHost: async () => ({ host }), drive });
  return { deps, dir, shared: path.join(reports, cfg.folderName) };
}

test('000 はショートカットを優先し、014 の共有台帳とステータスを維持する', async t => {
  const { deps, dir, shared } = await fixture(t, '000');
  fs.mkdirSync(shared, { recursive: true });
  for (const name of ['state.json', 'status.md']) fs.writeFileSync(path.join(shared, name), '014');
  await deps.save(state, now);
  for (const [local, remote] of [['state.json', 'state-000.json'], ['status.md', 'status-000.md']]) {
    assert.equal(fs.readFileSync(path.join(shared, local), 'utf8'), '014');
    assert.equal(fs.readFileSync(path.join(shared, remote), 'utf8'), fs.readFileSync(path.join(dir, local), 'utf8'));
  }
});

test('014 は G: 不在で失敗し、存在すれば従来名で保存する', async t => {
  const { deps, shared } = await fixture(t, '014');
  await assert.rejects(deps.save(state, now), /Drive共有/);
  fs.mkdirSync(shared, { recursive: true });
  await deps.save(state, now);
  assert.deepEqual(fs.readdirSync(shared).sort(), ['state.json', 'status.md']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(shared, 'state.json'))), state);
});

test('000 は G: 不在時、Drive の該当フォルダ内で同名更新と新規作成を行う', async t => {
  const writes = [];
  const drive = () => driveDeps({
    getOrderDriveToken: async () => 'fixture',
    async driveApi(token, raw, init = {}) {
      const url = new URL(raw), q = url.searchParams.get('q');
      if (q?.includes('mimeType=')) {
        assert.match(q, /'1EP6VG3SCbL8ftslzV4079OHhFzpP-OVi' in parents/);
        return Response.json({ files: [{ id: q.includes("name='send-ledger'") ? 'ledger' : 'outbox' }] });
      }
      if (q) {
        assert.match(q, /'ledger' in parents and name='(state-000.json|status-000.md)'|'outbox' in parents and name='notice.md'/);
        return Response.json({ files: q.includes('state-000.json') ? [{ id: 'existing' }] : [] });
      }
      writes.push({ path: url.pathname, ...init });
      return Response.json({ id: 'created' });
    },
  });
  const { deps, dir } = await fixture(t, '000', drive);
  await deps.save(state, now);
  await deps.write('push-outbox/notice.md', 'notice');
  assert.deepEqual(writes.map(w => w.method), ['PATCH', 'POST', 'POST']);
  assert.match(writes[0].path, /files\/existing$/);
  assert.match(writes[0].headers['Content-Type'], /application\/json/);
  assert.equal(writes[0].body, fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  assert.match(writes[1].body, /"name":"status-000.md","parents":\["ledger"\]/);
  assert.match(writes[2].body, /"name":"notice.md","parents":\["outbox"\]/);
  await assert.rejects(deps.write('../state.json', ''), /範囲外/);
});

test('000 は Drive 上の既存指示を確認し、同一IDの再試行では追記しない', async t => {
  let text = '', count = 0;
  const { deps } = await fixture(t, '000', async () => ({
    async read(name) { assert.equal(name, 'order-011.md'); return { text }; },
    async append(pc, block) { count++; text += block; return { pc, orderId: 'abc' }; },
  }));
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await deps.appendOrder('011', '指示ID: abc\n本文'), { pc: '011', orderId: 'abc' });
  }
  assert.equal(count, 1);
});
