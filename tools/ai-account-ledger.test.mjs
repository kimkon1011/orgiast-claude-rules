import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCard, validateCard, readLedger, matchDomain, findAccount, registrableDomain, renderCard, writeCard, resolveLedgerDir } from './lib/ai-account-ledger.mjs';
import { main } from './ai-account-ledger.mjs';

const config = { stores: ['secure-vault', '1password'], ledgerDirs: [] };
const complete = { service: 'Beds24', domain: 'beds24.com', username: 'testowner01', createdBy: 'ふわ', createdAt: '2026-12-12T13:09:48+09:00', store: 'secure-vault', storedAt: '2026-12-12T13:10:00+09:00', storeProof: '一覧に1件', freshSigninAt: '2026-12-12T13:11:00+09:00', freshSigninContext: '新しいブラウザで保存ログインだけで成功' };
function temp(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-ledger-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }

test('台帳の完全性・保存の証拠・時刻順・状態を検証する', () => {
  assert.equal(validateCard(complete, config).complete, true);
  assert.deepEqual(validateCard({ ...complete, storeProof: '' }, config).missing, ['保存の証拠']);
  assert.equal(validateCard({ ...complete, freshSigninAt: '2026-12-12T04:09:00Z' }, config).complete, false);
  assert.equal(validateCard({ ...complete, storedAt: '2026-12-12T04:00:00Z' }, config).complete, false);
  assert.equal(validateCard({ ...complete, createdAt: 'invalid' }, config).complete, false);
  assert.equal(validateCard({ ...complete, store: 'other' }, config).complete, false);
  assert.equal(validateCard({ status: 'not-ai-created' }, config).complete, true);
  assert.equal(validateCard({ status: 'abandoned' }, config).complete, false);
  assert.equal(validateCard(parseCard('status: abandoned\nreason: 試行中止'), config).complete, true);
  assert.equal(validateCard({ status: 'invalid' }, config).complete, false);
});

test('秘密キーは読取時に値を捨て、render/write/CLIでも拒否する', t => {
  const dir = temp(t), secret = 'test-only-SensitiveValue';
  for (const key of ['password', 'passwd', 'secret', 'secretKeys', 'access_token', 'pin', '暗証番号', 'パスワード']) {
    const card = parseCard(renderCard(complete) + `${key}: ${secret}\n`);
    assert.ok(!JSON.stringify(card).includes(secret));
    const validation = validateCard(card, config);
    assert.equal(validation.complete, false);
    assert.ok(validation.problems.includes(`秘密の値を台帳に書いている（キー名: ${key}）`));
    assert.ok(!JSON.stringify(validation).includes(secret));
    assert.throws(() => renderCard({ ...complete, [key]: secret }), e => !e.message.includes(secret));
    assert.throws(() => writeCard(dir, { ...complete, extra: { [key]: secret } }), e => !e.message.includes(secret));
  }
  const result = spawnSync(process.execPath, [fileURLToPath(new URL('./ai-account-ledger.mjs', import.meta.url)), 'add', '--password', 'abc', '--dir', dir], { encoding: 'utf8' });
  assert.equal(result.status, 64); assert.ok(!(result.stdout + result.stderr).includes('abc'));
  assert.throws(() => renderCard({ ...complete, storeProof: `ok\npassword: ${secret}` }), e => !e.message.includes(secret));
});

test('カードはキー単位でマージしREADMEと非mdを除外、読めないカードも継続する', t => {
  const dir = temp(t), file = writeCard(dir, { ...complete, extra: { note: '保持' } });
  writeCard(dir, { domain: complete.domain, username: complete.username, owner: 'team' });
  fs.writeFileSync(path.join(dir, 'README.md'), 'readme'); fs.writeFileSync(path.join(dir, 'other.json'), '{}');
  fs.mkdirSync(path.join(dir, 'unreadable.md'));
  const entries = readLedger(dir, config);
  assert.equal(entries.length, 2);
  const entry = entries.find(e => e.file === file);
  assert.equal(entry.card.extra.note, '保持'); assert.equal(entry.card.owner, 'team'); assert.equal(entry.validation.complete, true);
  assert.equal(entries.find(e => e.file.endsWith('unreadable.md')).validation.complete, false);
  assert.equal(path.basename(writeCard(dir, { domain: 'beds24.com', username: '../a:b/c' })), 'beds24.com__.._a_b_c.md');
});

test('ドメイン・サービス・ユーザー名を優先順で照合する', () => {
  assert.ok(matchDomain('control.beds24.com', 'beds24.com')); assert.ok(!matchDomain('notbeds24.com', 'beds24.com'));
  for (const [host, domain] of [['a.b.co.jp', 'b.co.jp'], ['x.a.com.au', 'a.com.au'], ['x.a.co.uk', 'a.co.uk'], ['x.beds24.com', 'beds24.com'], ['127.0.0.1', '127.0.0.1']]) assert.equal(registrableDomain(host), domain);
  const entries = [{ card: complete }, { card: { ...complete, username: 'other', signupEmail: 'other@example.com' } }];
  assert.equal(findAccount(entries, { domain: 'control.beds24.com', username: 'testowner01' }).length, 1);
  assert.equal(findAccount(entries, { domain: 'beds24.com', username: 'missing' }).length, 2);
  assert.equal(findAccount(entries, { domain: 'beds24.com', username: 'other@example.com' }).length, 1);
  assert.equal(findAccount(entries, { service: 'BEDS24' }).length, 2);
  assert.equal(findAccount(entries, { domain: 'other.com', service: 'Beds24' }).length, 0);
});

test('台帳ディレクトリは明示・環境変数・存在する設定・homeの順で選ぶ', t => {
  const dir = temp(t), home = path.join(dir, 'home');
  const cfg = { ...config, ledgerDirs: [path.join(dir, 'missing'), dir] };
  assert.equal(resolveLedgerDir({ dir: 'override', config: cfg, env: { AI_ACCOUNT_LEDGER_DIR: 'env' }, home }), 'override');
  assert.equal(resolveLedgerDir({ config: cfg, env: { AI_ACCOUNT_LEDGER_DIR: 'env' }, home }), 'env');
  assert.equal(resolveLedgerDir({ config: cfg, env: {}, home }), dir);
  assert.equal(resolveLedgerDir({ config, env: {}, home }), path.join(home, 'gb-reports', 'ai-account-ledger'));
});

test('CLI add→check→prove→listと存在しないカードの終了コード', t => {
  const dir = temp(t), output = [], deps = { output: x => output.push(x), now: '2026-12-12T04:12:00Z', env: {} };
  const call = args => main([...args, '--dir', dir], deps);
  assert.equal(call(['check', '--domain', 'beds24.com']), 3);
  assert.equal(call(['add', '--service', 'Beds24', '--domain', 'beds24.com', '--username', 'testowner01', '--created-by', 'ふわ']), 0);
  assert.equal(call(['check', '--domain', 'beds24.com']), 2);
  assert.ok(output.at(-1).includes('保存の証拠'));
  assert.equal(call(['prove', '--domain', 'beds24.com', '--store', 'secure-vault', '--proof', '一覧に1件', '--fresh-signin-context', '新しいブラウザで保存ログイン']), 0);
  assert.equal(call(['list']), 0); assert.ok(output.at(-1).includes('完全'));
});
