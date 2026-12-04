import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveMailTarget, main } from './fleet-mail.mjs';

const pcMap = {
  'fleet-a': { hostname: 'HOST-EIGHT', remoteName: '作業用008', aliases: ['event-seat'] },
  'fleet-b': { hostname: 'HOST-FOURTEEN', remoteName: '作業用０１４' },
  'fleet-c': { hostname: 'pc011', remoteName: '作業用011' },
  'fleet-d': { hostname: 'pc004', remoteName: '作業用004' },
};

test('unresolved non-event candidates exclude restricted PC aliases and preserve multiple accounts', () => {
  assert.deepEqual(resolveMailTarget('fleet-', pcMap).candidates, ['fleet-c', 'fleet-d']);
  assert.deepEqual(resolveMailTarget('fleet-', pcMap, [], {}, { title: '監査', category: 'other' }).candidates, ['fleet-c', 'fleet-d']);
  const beacons = [{ label: 'fleet-a', hostname: 'HOST-EIGHT' }];
  assert.deepEqual(resolveMailTarget('HOST-E', pcMap, beacons).candidates, []);
});

test('event categories preserve restricted candidates', () => {
  assert.deepEqual(resolveMailTarget('fleet-', pcMap, [], {}, 'event-production').candidates, Object.keys(pcMap));
  assert.deepEqual(resolveMailTarget('fleet-', pcMap, [], {}, { prompt: '展示会の営業' }).candidates, Object.keys(pcMap));
});

test('explicit address, hostname, alias and broadcast resolution remain unchanged for replies and reports', () => {
  for (const to of ['fleet-a', 'HOST-EIGHT', 'event-seat', '作業用008']) {
    assert.deepEqual(resolveMailTarget(to, pcMap, [], {}, 'other'), { to: 'fleet-a', resolved: true });
  }
  assert.deepEqual(resolveMailTarget('all', pcMap), { to: 'all', resolved: true });
});

test('send candidate selection categorizes the supplied title and body without sending', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-scope-'));
  fs.mkdirSync(path.join(home, '.claude'));
  const body = path.join(home, 'body.txt');
  const errors = [];
  const deps = { home, pcMap, identity: { hostname: 'kim-PC' },
    stderr: value => errors.push(value), stdout: () => {},
    request: async () => assert.fail('network send forbidden'),
    fetchBeacons: async () => ({ ok: true, beacons: [{ label: 'fleet-a' }], serverPolls: {} }),
  };
  const args = ['--send', '--dry-run', '--to', 'fleet-', '--kind', 'prompt', '--body-file', body, '--why', '調査'];
  fs.writeFileSync(body, '定時の監査');
  assert.equal(await main(args, deps), 4);
  assert.match(errors.at(-1), /候補: fleet-c, fleet-d/);
  errors.length = 0;
  fs.writeFileSync(body, '展示会の出展企業を調査');
  assert.equal(await main(args, deps), 4);
  assert.match(errors.at(-1), /候補: fleet-a, fleet-b, fleet-c, fleet-d/);
});
