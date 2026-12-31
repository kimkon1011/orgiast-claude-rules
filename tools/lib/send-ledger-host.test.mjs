import test from 'node:test';
import assert from 'node:assert/strict';
import { driveDeps } from '../order-pickup-watch.mjs';
import { checkLedgerHost } from './send-ledger-host.mjs';
import { loadConfig } from './send-ledger-reserve.mjs';

const cfg = loadConfig();
const now = Date.parse('2026-12-16T04:00:00Z');
const heartbeatAt = '2026-12-16T01:00:00.000Z';
function check(pc, modifiedTime = heartbeatAt) {
  return checkLedgerHost(cfg, { pc, now, drive: () => driveDeps({
    getOrderDriveToken: async () => 'fixture',
    findOrderDriveFile: async ({ name }) => {
      assert.equal(name, 'latest-order-poll-014.md');
      return modifiedTime ? { id: 'fixture', modifiedTime } : null;
    },
    driveApi: async () => ({ text: async () => 'fixture' }),
  }) });
}

test('014 は Drive にアクセスせず許可', async () => {
  let reads = 0;
  const result = await checkLedgerHost(cfg, { pc: 'DELL', now, drive: () => { reads++; } });
  assert.equal(result.host, '014');
  assert.equal(reads, 0);
});

test('000 は180分ちょうどから代行でき、理由と心拍時刻を返す', async () => {
  const result = await check('kim-PC');
  assert.equal(result.host, '000');
  assert.equal(result.heartbeatAt, heartbeatAt);
  assert.match(result.reason, /180分前.*予備ホスト000/);
  assert.equal((await check('000KIMPC', '2026-12-15T01:00:00Z')).host, '000');
});

test('000 でも180分に1ミリ秒足りなければ拒否', async () => {
  await assert.rejects(check('kim-PC', '2026-12-16T01:00:00.001Z'),
    /ホスト014の心拍: 2026-12-16T01:00:00.001Z（179分前）。予備ホストは 000/);
});

test('心拍の欠落・不正時刻・未来時刻・Drive 障害では代行不可', async () => {
  for (const time of [null, 'invalid', '2026-12-16T04:01:00Z']) {
    await assert.rejects(check('kim-PC', time), /心拍: 取得不能/);
  }
  await assert.rejects(checkLedgerHost(cfg, { pc: 'kim-PC', now, drive: async () => { throw Error('403'); } }),
    /心拍: 取得不能/);
});

test('心拍停止中も他席や未登録PCは拒否', async () => {
  for (const pc of ['w018-PC', 'unknown000']) {
    await assert.rejects(check(pc), /ホストPC 014.*request.*180分前.*予備ホストは 000/);
  }
});
