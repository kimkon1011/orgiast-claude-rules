import test from 'node:test';
import assert from 'node:assert/strict';
import { accountForPc, isRestrictedPc, isPcAllowedFor, filterPcsFor, taskCategory, loadAccountScope, nonEventFallbackPcs } from './account-scope.mjs';

test('PC account lookup uses claude-pace accounts and host aliases', () => {
  for (const pc of ['008', '作業用008', 'pc008', 8, '014']) assert.equal(accountForPc(pc), 'seisaku-team@orgiast.jp');
  assert.equal(accountForPc('kim-PC'), 'kim@orgiast.jp');
  assert.equal(accountForPc('000KimPC'), 'kim@orgiast.jp');
  assert.equal(accountForPc('未知'), null);
  assert.equal(accountForPc('777', { accounts: { 'seisaku-team@orgiast.jp': { pcs: ['777'] } } }), 'seisaku-team@orgiast.jp');
});

test('restricted accounts only allow the configured event categories', () => {
  assert.equal(isRestrictedPc('008'), true);
  assert.equal(isRestrictedPc('011'), false);
  for (const pc of ['008', '014', '作業用008']) {
    for (const category of ['other', undefined, '', 'nightly']) assert.equal(isPcAllowedFor(pc, category), false);
    for (const category of ['event-sales', 'event-production']) assert.equal(isPcAllowedFor(pc, category), true);
  }
  assert.equal(isPcAllowedFor('011', undefined), true);
  const paceConfig = { accounts: { 'seisaku-team@orgiast.jp': { pcs: ['777'] } } };
  assert.equal(isPcAllowedFor('777', 'other', { paceConfig }), false);
});

test('filter preserves candidate order and event routes', () => {
  const pcs = ['014', '011', '008', '000', '999'];
  assert.deepEqual(filterPcsFor('other', pcs), ['011', '000', '999']);
  assert.deepEqual(filterPcsFor('event-sales', pcs), pcs);
  assert.deepEqual(nonEventFallbackPcs(), ['000', '011', '018', '004', '019', '999']);
});

test('missing or unreadable configuration falls back to unrestricted behavior', () => {
  const scope = loadAccountScope(new URL('./nonexistent-account-scope.json', import.meta.url));
  assert.equal(scope, null);
  assert.equal(isRestrictedPc('008', { scope }), false);
  assert.deepEqual(filterPcsFor('other', ['008', '014'], { scope }), ['008', '014']);
  assert.equal(isPcAllowedFor('008', 'other', { paceConfig: null }), true);
});

test('task categories prefer explicit categories over title/prompt keywords', () => {
  assert.equal(taskCategory({ category: 'other', title: '展示会' }), 'other');
  assert.equal(taskCategory({ category: '', title: '展示会' }), 'other');
  assert.equal(taskCategory({ category: 'event-production', title: '設計' }), 'event-production');
  for (const word of ['展示会', 'ブース', 'イベント', '出展企業', 'Reブース', '物産展', '催事', '音響', '照明', '司会']) {
    assert.equal(taskCategory({ title: word }), 'event-sales');
    assert.equal(taskCategory({ prompt: word }), 'event-sales');
  }
  assert.equal(taskCategory({ title: '全社の定時監査' }), 'other');
  assert.equal(taskCategory(), 'other');
});
