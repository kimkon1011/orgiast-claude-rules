import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseCard, validateCard, readLedger, matchDomain, findAccount, registrableDomain, renderCard, writeCard, resolveLedgerDir, suggestNextAction, resolveAccountStore } from './lib/ai-account-ledger.mjs';
import { main } from './ai-account-ledger.mjs';

const config = { stores: ['secure-vault', '1password'], ledgerDirs: [] };
const complete = { service: 'Beds24', domain: 'beds24.com', username: 'testowner01', createdBy: 'ふわ', createdAt: '2026-12-12T13:09:48+09:00', store: 'secure-vault', storedAt: '2026-12-12T13:10:00+09:00', storeProof: '一覧に1件', freshSigninAt: '2026-12-12T13:11:00+09:00', freshSigninContext: '新しいブラウザで保存ログインだけで成功' };

test('mail-reset は受信箱を保存の証拠に含め、既存の完全性検査も維持する', () => {
  const card = { ...complete, store: 'mail-reset', storeProof: 'lahaina.ushimado@gmail.com で再設定メールを確認' };
  assert.equal(validateCard(card).complete, true);
  assert.ok(validateCard({ ...card, storeProof: '再設定メールを確認' }).problems.includes('mail-reset の保存の証拠に受信箱が無い'));
  assert.equal(validateCard({ ...card, freshSigninAt: '' }).complete, false);
});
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
  assert.equal(findAccount(entries, { domain: 'beds24.com', signupEmail: 'other@example.com' }).length, 1);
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
  assert.equal(call(['add', '--service', 'Beds24', '--domain', 'beds24.com', '--username', 'testowner01', '--created-by', 'ふわ', '--password-origin', 'ai-generated']), 0);
  assert.equal(readLedger(dir, config)[0].card.passwordOrigin, 'ai-generated');
  assert.equal(call(['check', '--domain', 'beds24.com']), 2);
  assert.ok(output.at(-1).includes('保存の証拠'));
  assert.equal(call(['prove', '--domain', 'beds24.com', '--store', 'secure-vault', '--proof', '一覧に1件', '--fresh-signin-context', '新しいブラウザで保存ログイン']), 0);
  assert.equal(call(['list']), 0); assert.ok(output.at(-1).includes('完全'));
});

test('passwordOrigin は4値だけを受け付け、未設定の既存カードは unknown として互換を保つ', t => {
  assert.equal(parseCard(renderCard(complete)).passwordOrigin, 'unknown');
  assert.equal(validateCard(complete, config).complete, true);
  assert.equal(validateCard({ ...complete, passwordOrigin: 'invalid' }, config).complete, false);
  const dir = temp(t), output = [], deps = { output: text => output.push(text), env: {} };
  assert.equal(main(['add', '--dir', dir, '--service', 'Fixture', '--domain', 'fixture.test', '--username', 'person', '--created-by', 'test', '--password-origin', 'invalid'], deps), 64);
});

test('next は完全・AI可読メール・AI不可メール・カードなしの4通りを返す', t => {
  const cfg = { ...config, aiMailboxes: ['lahaina.ushimado@gmail.com'] };
  assert.deepEqual(suggestNextAction(complete, cfg), { message: '完了（追加の作業なし）', exitCode: 0 });
  assert.match(suggestNextAction({ ...complete, signupEmail: 'lahaina.ushimado@gmail.com', storeProof: '' }, cfg).message, /再設定を自分で発行.*金さんに聞かない/);
  assert.match(suggestNextAction({ ...complete, signupEmail: 'human@example.test', storeProof: '' }, cfg).message, /次に人がサインインする1回.*依頼は1回だけ/);
  const dir = temp(t), output = [];
  assert.equal(main(['next', '--dir', dir, '--domain', 'missing.test'], { output: text => output.push(text), env: {} }), 3);
  assert.equal(output.at(-1), '台帳カードなし');
});

test('store 空は createdBy の表記ゆれから既定保存先を選び、不明なら未決定を明示する', () => {
  const cfg = { ...config, actors: { fuwa: { store: 'secure-vault' }, 'claude-code': { store: '1password' } } };
  assert.equal(resolveAccountStore({ store: '', createdBy: 'ふわ' }, cfg), 'secure-vault');
  assert.equal(resolveAccountStore({ store: '', createdBy: 'fuwa' }, cfg), 'secure-vault');
  assert.equal(resolveAccountStore({ store: '', createdBy: 'Claude Code（014）' }, cfg), '1password');
  assert.equal(resolveAccountStore({ store: '', createdBy: 'claude-code' }, cfg), '1password');
  const unknown = suggestNextAction({ ...complete, store: '', storeProof: '', createdBy: '不明' }, cfg).message;
  assert.match(unknown, /保管庫（置き場所が未決定：決めてから実行）/);
  assert.doesNotMatch(unknown, /（未設定）/);
});

test('CLI表示は日時・経過分・数字入りパスを保ち、模擬パスワードは伏せる', t => {
  const dir = temp(t), output = [], state = path.join(dir, 'state.json'), inbox = path.join(dir, 'inbox.txt');
  writeCard(dir, { service: 'Fixture password: mock-secret-1234', domain: 'fixture.test', username: 'person', createdBy: 'Claude Code（014）', createdAt: '2026-12-14T00:00:00Z', store: '', passwordOrigin: 'unknown' });
  assert.equal(main(['list', '--dir', dir], { output: text => output.push(text), env: {} }), 2);
  assert.match(output.at(-1), new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(output.at(-1), /mock-secret-1234/);
  assert.equal(main(['sweep', '--dir', dir, '--state', state, '--inbox', inbox], { output: text => output.push(text), env: {}, now: '2026-12-14T00:31:00Z' }), 2);
  const shown = output.join('\n');
  assert.match(shown, /2026-12-14T00:00:00Z/);
  assert.match(shown, /31分/);
  assert.doesNotMatch(shown, /20\*\*-12-14|31\*\*分|mock-secret-1234/);
  assert.match(shown, /1password への保存/);
});

test('sweep は15分前を除外し、超過・24時間抑止・解消・除外ファイル・秘密非出力を満たす', t => {
  const dir = temp(t), state = path.join(dir, 'state.json'), inbox = path.join(dir, 'inbox.txt'), output = [];
  const secret = 'DUMMY_PASSWORD_MUST_NOT_LEAK';
  fs.writeFileSync(path.join(dir, 'README.md'), `password: ${secret}\n`);
  fs.writeFileSync(path.join(dir, '_ignored.md'), `password: ${secret}\n`);
  fs.writeFileSync(path.join(dir, 'desktop.ini'), `password=${secret}\n`);
  writeCard(dir, { service: 'Fixture', domain: 'fixture.test', username: 'person@example.test', signupEmail: 'lahaina.ushimado@gmail.com', createdBy: 'test', createdAt: '2026-12-14T00:00:00Z', store: 'secure-vault', passwordOrigin: 'human-typed' });
  const call = (now, extra = []) => main(['sweep', '--dir', dir, '--state', state, '--inbox', inbox, ...extra], { output: text => output.push(text), now, env: {} });
  assert.equal(call('2026-12-14T00:14:59Z'), 0);
  assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /保存漏れ 0件/);
  assert.equal(call('2026-12-14T00:16:00Z'), 2);
  const overdue = fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8');
  assert.match(overdue, /保存漏れ|Fixture/); assert.match(overdue, /pe\*\*\*@example\.test/); assert.match(overdue, /再設定を自分で発行/);
  const firstInbox = fs.readFileSync(inbox, 'utf8');
  assert.equal(call('2026-12-14T23:00:00Z'), 2); assert.equal(fs.readFileSync(inbox, 'utf8'), firstInbox);
  assert.equal(call('2026-12-15T00:16:01Z'), 2); assert.ok(fs.readFileSync(inbox, 'utf8').length > firstInbox.length);
  writeCard(dir, { ...complete, service: 'Fixture', domain: 'fixture.test', username: 'person@example.test', signupEmail: 'lahaina.ushimado@gmail.com', createdAt: '2026-12-14T00:00:00Z', storedAt: '2026-12-14T00:16:00Z', freshSigninAt: '2026-12-14T00:17:00Z', passwordOrigin: 'human-typed' });
  assert.equal(call('2026-12-15T00:17:00Z'), 0); assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /保存漏れ 0件/);
  assert.deepEqual(JSON.parse(fs.readFileSync(state, 'utf8')).written, {});
  for (const text of [...output, fs.readFileSync(inbox, 'utf8'), fs.readFileSync(state, 'utf8'), fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8')]) assert.doesNotMatch(text, new RegExp(secret));
});

test('sweep は --inbox が無ければ既存 kim-inbox 書き手を初回と24時間後だけ呼ぶ', t => {
  const dir = temp(t), state = path.join(dir, 'state.json'), notified = [];
  writeCard(dir, { service: 'Fixture', domain: 'notify.test', username: 'person', createdBy: 'test', createdAt: '2026-12-14T00:00:00Z', store: 'secure-vault', passwordOrigin: 'human-typed' });
  const call = now => main(['sweep', '--dir', dir, '--state', state], { output: () => {}, now, env: {}, notify: item => notified.push(item) });
  assert.equal(call('2026-12-14T00:16:00Z'), 2); assert.equal(notified.length, 1);
  assert.equal(call('2026-12-14T23:59:00Z'), 2); assert.equal(notified.length, 1);
  assert.equal(call('2026-12-15T00:16:00Z'), 2); assert.equal(notified.length, 2);
  assert.match(notified[0].line, /保存漏れ/); assert.doesNotMatch(notified[0].line, /password/i);
});

test('sweep は見張りの作成検出を台帳カードなし→不完全カード→prove完了まで追う', t => {
  const dir = temp(t), state = path.join(dir, 'sweep-state.json'), interceptor = path.join(dir, 'interceptor.json'), inbox = path.join(dir, 'inbox.txt'), output = [];
  const secret = 'RAKUTEN_FIXTURE_PASSWORD_MUST_NOT_LEAK';
  fs.writeFileSync(interceptor, JSON.stringify({ chats: { rakuten: { accountEvents: {
    'rakuten.co.jp+lahaina.ushimado@gmail.com': { domain: 'rakuten.co.jp', service: '楽天', username: 'lahaina.ushimado@gmail.com', firstAt: '2026-12-14T00:00:00Z', resolvedAt: null, fixturePassword: secret }
  } } } }));
  const call = () => main(['sweep', '--dir', dir, '--state', state, '--inbox', inbox, '--interceptor-state', interceptor], { output: text => output.push(text), now: '2026-12-14T00:16:00Z', env: {} });
  assert.equal(call(), 2);
  assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /台帳カードなし/);
  assert.match(fs.readFileSync(inbox, 'utf8'), /台帳カードなし/);
  writeCard(dir, { service: '楽天', domain: 'rakuten.co.jp', username: 'different@example.com', createdBy: 'test', createdAt: '2026-12-14T00:00:00Z', status: 'not-ai-created' });
  assert.equal(call(), 2); assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /台帳カードなし/);
  assert.equal(main(['add', '--dir', dir, '--service', '楽天', '--domain', 'rakuten.co.jp', '--username', 'lahaina.ushimado@gmail.com', '--created-by', 'ふわ', '--password-origin', 'unknown'], { output: () => {}, now: '2026-12-14T00:00:00Z', env: {} }), 0);
  assert.equal(call(), 2);
  const incomplete = fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8');
  assert.doesNotMatch(incomplete, /台帳カードなし/); assert.match(incomplete, /保存の証拠/);
  assert.equal(main(['prove', '--dir', dir, '--domain', 'rakuten.co.jp', '--username', 'lahaina.ushimado@gmail.com', '--store', 'secure-vault', '--proof', '一覧に1件', '--fresh-signin-context', '新しいブラウザ'], { output: () => {}, now: '2026-12-14T00:17:00Z', env: {} }), 0);
  assert.equal(call(), 0); assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /保存漏れ 0件/);
  for (const text of [...output, fs.readFileSync(interceptor, 'utf8').replace(secret, ''), fs.readFileSync(inbox, 'utf8'), fs.readFileSync(state, 'utf8'), fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8')]) assert.doesNotMatch(text, new RegExp(secret));
});

test('sweep は見張り状態が無い時は黙って続け、壊れている時は診断行だけを書く', t => {
  const dir = temp(t), state = path.join(dir, 'state.json'), missing = path.join(dir, 'missing.json'), broken = path.join(dir, 'broken.json');
  fs.writeFileSync(broken, '{broken');
  const call = file => main(['sweep', '--dir', dir, '--state', state, '--interceptor-state', file], { output: () => {}, now: '2026-12-14T00:16:00Z', env: {} });
  assert.equal(call(missing), 0); assert.doesNotMatch(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /見張りの状態を読めない/);
  assert.equal(call(broken), 0); assert.match(fs.readFileSync(path.join(dir, '_overdue.md'), 'utf8'), /見張りの状態を読めない/);
});
