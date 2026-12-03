import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main, grantOrVerify, readEvidence, recordEvidence, hasEvidence, normalizeKey, chatEmails, getShareToken } from './share-evidence.mjs';

function fixture(t, permissions = [{ type: 'user', emailAddress: 'a@example.com', role: 'reader' }]) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'share-evidence-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const requests = [];
  return { home, requests, getToken: async () => 'mock', fetchImpl: async (url, options) => {
    requests.push({ url, options });
    return Response.json(options.method === 'POST' ? { id: 'mock-permission' } : { permissions });
  } };
}
test('grant suppresses notification, uses user ACL and records only read-back evidence', async t => {
  const deps = fixture(t);
  const result = await grantOrVerify({ id: 'https://docs.google.com/spreadsheets/d/file123/edit', to: 'A@example.com', grant: true }, deps);
  assert.equal(result.recorded.length, 1);
  const create = deps.requests[0];
  assert.equal(new URL(create.url).searchParams.get('sendNotificationEmail'), 'false');
  assert.equal(new URL(create.url).searchParams.get('supportsAllDrives'), 'true');
  assert.deepEqual(JSON.parse(create.options.body), { type: 'user', role: 'reader', emailAddress: 'a@example.com' });
  assert.deepEqual(readEvidence(deps).map(({ ts, ...row }) => row), [{ key: 'file123', recipient: 'a@example.com', role: 'reader', source: 'grant' }]);
});
test('grant rejects anyone/domain before authentication or API calls (exit 2)', async t => {
  const deps = fixture(t);
  for (const to of ['anyone', 'domain', 'a@example.com,anyone']) {
    assert.equal(await main(['grant', '--id', 'file123', '--to', to], deps), 2);
  }
  assert.equal(await main(['grant', '--id', 'file123', '--to', 'a@example.com', '--type', 'domain'], deps), 2);
  assert.equal(deps.requests.length, 0);
});
test('grant never records an unconfirmed create; partial success records only confirmed people', async t => {
  const deps = fixture(t);
  assert.equal(await main(['grant', '--id', 'file123', '--to', 'a@example.com,b@example.com'], deps), 1);
  assert.deepEqual(readEvidence(deps).map(x => x.recipient), ['a@example.com']);
  const empty = fixture(t, []);
  assert.equal(await main(['grant', '--id', 'file123', '--to', 'a@example.com'], empty), 1);
  assert.deepEqual(readEvidence(empty), []);
  const weaker = fixture(t);
  assert.equal(await main(['grant', '--id', 'file123', '--to', 'a@example.com', '--role', 'writer'], weaker), 1);
  assert.deepEqual(readEvidence(weaker), []);
});
test('verify is read-only, paginates, rejects deleted/expired/view permissions', async t => {
  const deps = fixture(t);
  assert.equal(await main(['verify', '--id', 'file123', '--to', 'a@example.com'], deps), 0);
  assert.ok(deps.requests.every(x => x.options.method !== 'POST'));
  assert.equal(readEvidence(deps)[0].source, 'verify');
  for (const extra of [{ deleted: true }, { view: 'published' }, { expirationTime: '2000-01-01T00:00:00Z' }, { expirationTime: 'invalid' }, { role: 'unknown' }]) {
    const bad = fixture(t, [{ type: 'user', emailAddress: 'a@example.com', role: 'reader', ...extra }]);
    assert.equal(await main(['verify', '--id', 'file123', '--to', 'a@example.com'], bad), 1);
    assert.equal(readEvidence(bad).length, 0);
  }
  let pages = 0;
  const paged = fixture(t);
  paged.fetchImpl = async url => {
    if (!url.includes('/permissions?')) return Response.json({});
    pages++;
    return Response.json(url.includes('pageToken=next') ? { permissions: [{ type: 'user', role: 'writer', emailAddress: 'a@example.com' }] } : { permissions: [], nextPageToken: 'next' });
  };
  assert.equal((await grantOrVerify({ id: 'file123', to: 'a@example.com' }, paged)).recorded.length, 1);
  assert.equal(pages, 2);
});
test('files.get permissions avoid list fallback and domain grants only matching recipients', async t => {
  const deps = fixture(t);
  deps.fetchImpl = async (url, options) => {
    deps.requests.push({ url, options });
    assert.equal(url.includes('/permissions?'), false);
    return Response.json({ permissions: [{ type: 'domain', domain: 'ORGIAST.JP', role: 'reader' }] });
  };
  const result = await grantOrVerify({ id: 'file123', to: 'member@orgiast.jp,outside@example.com' }, deps);
  assert.deepEqual(result.recorded.map(x => x.recipient), ['member@orgiast.jp']);
  assert.deepEqual(result.missing, ['outside@example.com']);
  assert.equal(deps.requests.length, 1);
});
test('manual records normalize URL and email; chat IDs keep their case', async t => {
  const deps = fixture(t);
  assert.equal(await main(['record', '--id', 'https://APP.box.com/s/abc?b=2&a=1#preview', '--to', 'A@EXAMPLE.com', '--role', 'reader', '--source', 'manual'], deps), 0);
  assert.equal(readEvidence(deps)[0].key, 'https://app.box.com/s/abc?a=1&b=2');
  assert.equal(readEvidence(deps)[0].recipient, 'a@example.com');
  assert.equal(await main(['record', '--id', 'file123', '--to', 'chat:beeper:CaseID', '--source', 'manual'], deps), 0);
  assert.equal(readEvidence(deps)[1].recipient, 'chat:beeper:CaseID');
  assert.equal(await main(['record', '--id', 'file123', '--to', 'a@example.com', '--source', 'verify'], deps), 2);
  assert.equal(deps.requests.length, 0);
  assert.notEqual(normalizeKey('https://www.dropbox.com/scl/fi/abc?rlkey=a'), normalizeKey('https://www.dropbox.com/scl/fi/abc?rlkey=b'));
});
test('link-chat persists full recipient mapping and preserves other chats', async t => {
  const deps = fixture(t);
  assert.equal(await main(['link-chat', '--chat', 'beeper:CaseID', '--to', 'A@example.com,b@example.com'], deps), 0);
  assert.equal(await main(['link-chat', '--chat', 'line:group', '--to', 'c@example.com'], deps), 0);
  assert.deepEqual(chatEmails('beeper:CaseID', deps), ['a@example.com', 'b@example.com']);
  assert.deepEqual(chatEmails('beeper:caseid', deps), []);
  assert.equal(deps.requests.length, 0);
});
test('evidence validates age, role, source, key and every recipient', async t => {
  const deps = fixture(t), now = Date.now();
  recordEvidence({ id: 'file123', to: 'a@example.com', role: 'reader' }, { ...deps, now });
  assert.equal(hasEvidence('file123', ['a@example.com'], { ...deps, now, days: 7 }), true);
  assert.equal(hasEvidence('file123', ['a@example.com', 'b@example.com'], { ...deps, now, days: 7 }), false);
  for (const delta of [-1, 8 * 86400000]) assert.equal(hasEvidence('file123', ['a@example.com'], { ...deps, now: now + delta, days: 7 }), false);
  for (const row of [{ role: 'none' }, { source: 'unknown' }, { key: 'other' }, { ts: 'invalid' }]) {
    const evidence = [{ ...readEvidence(deps)[0], ...row }];
    assert.equal(hasEvidence('file123', ['a@example.com'], { evidence, now, days: 7 }), false);
  }
});
test('authentication tries only relay then proxy; no key fallback and no error leakage', async () => {
  const calls = [];
  assert.equal(await getShareToken({}, { tryRelayToken: async options => { calls.push('relay'); assert.equal(options.keyPath, ''); return 'mock'; }, proxyCredential: () => assert.fail('relay succeeded') }), 'mock');
  assert.equal(await getShareToken({}, { tryRelayToken: async () => { calls.push('relay'); throw Error('mock authentication error'); }, proxyCredential: () => { calls.push('proxy'); return 'mock-proxy'; } }), 'mock-proxy');
  await assert.rejects(getShareToken({}, { tryRelayToken: async () => null, proxyCredential: () => null }), /^Error: 認証がないため確認できません$/);
  assert.deepEqual(calls, ['relay', 'relay', 'proxy']);
});
test('missing token, API errors, malformed ACL and ignored abort timeout never record evidence', async t => {
  for (const overrides of [
    { getToken: async () => null },
    { fetchImpl: async () => new Response('', { status: 500 }) },
    { fetchImpl: async () => Response.json({}) },
    { getToken: async () => new Promise(() => {}), timeoutMs: 10 },
  ]) {
    const deps = { ...fixture(t), ...overrides };
    assert.equal(await main(['verify', '--id', 'file123', '--to', 'a@example.com'], deps), 1);
    assert.deepEqual(readEvidence(deps), []);
  }
});
