import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test, { after } from 'node:test';
import { addCheck, main } from './auto-progress.mjs';
import { checkPromise, executeCheck, preflightCheck, hasBashEnvExpansion, hasCheckError, isNetworkCheck, isFleetMailCheck, isSquashUnsafeLandingCheck, CHECK_ERROR_PATTERNS, resolveCheckShell, resolveCheckTimeout, CHECK_TIMEOUT_MS, NETWORK_CHECK_TIMEOUT_MS, FLEET_MAIL_CHECK_TIMEOUT_MS, MAX_CHECK_TIMEOUT_MS, CHECK_MAX_BUFFER_BYTES, pendingAction } from './auto-progress-check.mjs';
import { readLedger, writeLedger, ledgerFile } from './auto-progress-ledger.mjs';
import { run as watch } from './auto-progress-watch.mjs';
import { run as digest } from './auto-progress-digest.mjs';
import { checkArrivals } from './checks/wechat-ingest-arrived.mjs';
import { addItem, listItems, markSeen } from './kim-inbox.mjs';
const homes = [];
const tmp = () => { const home = fs.mkdtempSync(path.join(os.tmpdir(), 'progress-check-')); homes.push(home); fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'seisaku-team@orgiast.jp' } })); return home; };
after(() => homes.forEach(home => fs.rmSync(home, { recursive: true, force: true })));
const now = Date.parse('2026-10-23T00:00:00Z');
const register = home => addCheck({ home, now, session: 'session', check: 'node check.mjs', label: '着信確認', deadline: '+24h' });
const baseIo = { sheetConfig: () => null, digest: async () => ({}), resume: () => assert.fail('check must not resume'), askLlm: () => assert.fail('check must not infer') };
test('CLI validates deadline, replaces promise with label and registers a new revision', () => {
  const home = tmp();
  writeLedger(ledgerFile(home), [{ ts: new Date(now - 1).toISOString(), sessionId: 'session', status: 'open', promise: '元の約束', owner: 'owner' }]);
  const row = register(home);
  assert.equal(row.promise, '着信確認'); assert.equal(row.owner, 'owner');
  assert.equal(row.deadlineAt, '2026-10-24T00:00:00.000Z');
  assert.equal(readLedger(ledgerFile(home))[0].status, 'superseded');
  assert.throws(() => addCheck({ home, session: 's', check: 'x', label: 'x', deadline: 'bad' }), /deadline/);
  assert.equal(readLedger(ledgerFile(home)).length, 2);
});

test('auto-progress refuses a send promise without a matching approval marker', t => {
  const home = tmp();
  assert.throws(() => addCheck({ session: 'send-without-approval', check: 'exit 1', deadline: '+1d', label: '準備完了', nextClaude: 'LINEへ送信する', home, probe: () => ({ code: 1 }) }), /社外送信は登録できません/);
});
test('watch: overdue keeps checking without a new registration and completes on evidence', async () => {
  const home = tmp(); register(home); let code = 1, checks = 0;
  const io = { ...baseIo, cwdExists: () => false,
    executeCheck: () => { checks++; return { code, text: '確認結果\n本文は捨てる' }; },
    notifyOwner: async () => ({ delivered: 'dm' }) };
  await watch({ home, now, io });
  const later = now + 86400000;
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await watch({ home, now: later, io })).errors, []);
    assert.equal(readLedger(ledgerFile(home))[0].status, 'overdue');
  }
  assert.equal(checks, 3);
  assert.equal(fs.readFileSync(path.join(home, '.claude', 'next-session.md'), 'utf8').match(/- \[ \]/g).length, 1);
  code = 0;
  await watch({ home, now: later + 1, io });
  const row = readLedger(ledgerFile(home))[0];
  assert.equal(row.status, 'done'); assert.equal(row.checkText, '確認結果\n本文は捨てる');
  assert.equal(listItems(home).filter(item => /check 達成/.test(item.text)).length, 1);
});
test('watch: 未達は毎朝inboxに保存し、同じ内容の定期DMは送らない', async () => {
  const home = tmp(); register(home); const messages = [];
  const io = { ...baseIo, executeCheck: () => ({ code: 1, text: '未達: まだ届いていません' }),
    notifyOwner: async (_, text) => { messages.push(text); return { delivered: 'dm' }; } };
  for (const hours of [0, 1, 6, 7, 12]) await watch({ home, now: now + hours * 3600000, io });
  assert.equal(messages.length, 0);
  const daily = listItems(home).filter(item => item.dailyProgress);
  assert.equal(daily.length, 1); assert.match(daily[0].text, /未達: まだ届いていません/);
  assert.equal(readLedger(ledgerFile(home))[0].lastCheckOutput, '未達: まだ届いていません');
  await watch({ home, now: now + 24 * 3600000, io });
  assert.equal(messages.length, 0);
  assert.equal(readLedger(ledgerFile(home))[0].status, 'overdue');
  assert.equal(listItems(home).filter(item => item.source === 'auto-progress-heartbeat').length, 1);
});
  test('watch: failed completion delivery retries without running check again; dry run has no side effects', async () => {
  const home = tmp(); register(home); let checks = 0, sends = 0;
  const io = { ...baseIo, executeCheck: () => { checks++; return { code: 0, text: '完了' }; },
    notifyOwner: () => assert.fail('completion must not use Discord'),
    addKimInboxItem: async (home, options) => { if (++sends === 1) throw new Error('disk full'); return addItem(home, options); } };
  const before = fs.readFileSync(ledgerFile(home), 'utf8');
  await watch({ home, now, dryRun: true, io });
  assert.equal(checks, 0); assert.equal(fs.readFileSync(ledgerFile(home), 'utf8'), before);
  await watch({ home, now, io }); await watch({ home, now, io }); await watch({ home, now, io });
  assert.equal(checks, 1); assert.equal(sends, 2);
});
test('check errors do not mark done; repeated errors notify once', async () => {
  const home = tmp(); register(home); const messages = [];
  const io = { ...baseIo, executeCheck: () => ({ code: 2, text: '実行エラー' }), notifyOwner: async (_, text) => { messages.push(text); return { delivered: 'dm' }; } };
  await watch({ home, now, io }); await watch({ home, now, io });
  assert.equal(messages.length, 1); assert.match(messages[0], /確認処理エラー: 着信確認 実行エラー/);
  assert.equal(readLedger(ledgerFile(home))[0].status, 'open');
});
test('executeCheck honors exit contract, full output and bounded execution', () => {
  const command = `"${process.execPath}" -e "console.log('first');console.log('second');process.exit(1)"`;
  assert.deepEqual(executeCheck({ check: command }, { home: tmp() }), { code: 1, stdout: 'first\nsecond\n', text: 'first\nsecond', stderr: '' });
  const result = executeCheck({ check: 'anything' }, { home: tmp(), shellPath: null, spawnImpl: (_, options) => {
    assert.equal(options.timeout, CHECK_TIMEOUT_MS); assert.equal(options.windowsHide, true);
    return { status: null, error: new Error('timeout'), stdout: '' };
  } });
  assert.equal(result.code, null); assert.match(result.text, /timeout/);
});
test('executeCheck lets a row extend its timeout for network-bound checks, bounded and validated', () => {
  const seen = [];
  const spawnImpl = (_, options) => { seen.push(options.timeout); assert.equal(options.env.ORGIAST_CHECK_TIMEOUT_MS, String(options.timeout)); return { status: 0, stdout: 'ok' }; };
  executeCheck({ check: 'gh run view', checkTimeoutMs: 180000 }, { home: tmp(), shellPath: null, spawnImpl });
  executeCheck({ check: 'gh run view', checkTimeoutMs: 999999 }, { home: tmp(), shellPath: null, spawnImpl });
  executeCheck({ check: 'gh run view', checkTimeoutMs: 0 }, { home: tmp(), shellPath: null, spawnImpl });
  executeCheck({ check: 'gh run view', checkTimeoutMs: 'soon' }, { home: tmp(), shellPath: null, spawnImpl });
  assert.deepEqual(seen, [180000, MAX_CHECK_TIMEOUT_MS, NETWORK_CHECK_TIMEOUT_MS, NETWORK_CHECK_TIMEOUT_MS]);
});
test('executeCheck disables Git credential prompts and gives detected network checks 90 seconds by default', () => {
  for (const check of ['git fetch origin main', 'git ls-remote origin', 'gh pr view 1', 'curl https://example.test']) {
    executeCheck({ check }, { shellPath: null, spawnImpl: (_, options) => {
      assert.equal(options.timeout, NETWORK_CHECK_TIMEOUT_MS);
      assert.equal(options.env.GIT_TERMINAL_PROMPT, '0');
      assert.equal(options.env.GCM_INTERACTIVE, 'never');
      return { status: 1, stdout: '' };
    } });
  }
});
test('executeCheck detects git commands with options between git and subcommand', () => {
  // Test the regex pattern directly
  const networkCheckRegex = /(?:^|[;&|]\s*|\b)(?:git(?:\s+-[a-zA-Z0-9=\s.:\/\\\-]+)*\s+(?:fetch|ls-remote|pull|push)\b|gh\s+|curl\s+)/i;

  const positiveTests = [
    'git fetch origin main',
    'git ls-remote origin',
    'git -C C:/x fetch -q origin main',
    'git -c http.timeout=5 ls-remote origin',
    'sh -c \'git -C C:/Users/kimko/.claude/nightly-repo fetch -q origin main && ...\'',
    'git pull origin main',
    'git push origin main'
  ];

  const negativeTests = [
    'git -C x log',
    'git status',
    'git diff'
  ];

  for (const test of positiveTests) {
    assert.equal(networkCheckRegex.test(test), true, `Expected regex to match: ${test}`);
  }

  for (const test of negativeTests) {
    assert.equal(networkCheckRegex.test(test), false, `Expected regex to not match: ${test}`);
  }

  // Test cases for timeout assignment
  const testCases = [
    { check: 'git -C C:/x fetch -q origin main', expectedTimeout: NETWORK_CHECK_TIMEOUT_MS },
    { check: 'git -c http.timeout=5 ls-remote origin', expectedTimeout: NETWORK_CHECK_TIMEOUT_MS },
    { check: 'sh -c \'git -C C:/Users/kimko/.claude/nightly-repo fetch -q origin main && ...\'', expectedTimeout: NETWORK_CHECK_TIMEOUT_MS },
    { check: 'git -C x log', expectedTimeout: CHECK_TIMEOUT_MS },
  ];

  for (const { check, expectedTimeout } of testCases) {
    // First test isNetworkCheck directly
    if (expectedTimeout === NETWORK_CHECK_TIMEOUT_MS) {
      assert.equal(isNetworkCheck(check), true, `Expected ${check} to be recognized as network check`);
    } else {
      assert.equal(isNetworkCheck(check), false, `Expected ${check} to NOT be recognized as network check`);
    }

    // Then test executeCheck timeout assignment
    executeCheck({ check }, { shellPath: null, spawnImpl: (_, options) => {
      assert.equal(options.timeout, expectedTimeout, `Timeout mismatch for check: ${check}`);
      return { status: 1, stdout: '' };
    } });
  }
});
test('executeCheck retries a transient network failure once and reports a repeated failure as unknown', () => {
  let calls = 0;
  const recovered = executeCheck({ check: 'git fetch origin main' }, { shellPath: null, spawnImpl: () =>
    ++calls === 1 ? { status: 1, stderr: 'fatal: Could not resolve host: github.com' } : { status: 0, stdout: 'landed' } });
  assert.equal(calls, 2); assert.equal(recovered.code, 0); assert.equal(recovered.text, 'landed');
  calls = 0;
  const failed = executeCheck({ check: 'curl https://example.test' }, { shellPath: null, spawnImpl: () => {
    calls++; return { status: 1, stderr: 'curl: Failed to connect to example.test' };
  } });
  assert.equal(calls, 2); assert.equal(failed.code, null); assert.equal(failed.networkTransient, true);
  assert.match(failed.text, /判定不能: ネットワーク一過性エラー（1回再試行後）/);
});
test('executeCheck does not retry or report a transient network error when the check succeeds', () => {
  let calls = 0;
  const result = executeCheck({ check: 'git fetch origin main' }, { shellPath: null, spawnImpl: () => {
    calls++; return { status: 0, stdout: '', stderr: 'warning: Could not resolve host during an earlier attempt' };
  } });
  assert.equal(calls, 1);
  assert.equal(result.code, 0);
  assert.equal(result.networkTransient, undefined);
});
test('executeCheck reports a timeout as the bound and how to extend it, not as a shell failure', () => {
  const error = Object.assign(new Error('spawnSync C:\Program Files\Git\bin\bash.exe ETIMEDOUT'), { code: 'ETIMEDOUT' });
  const result = executeCheck({ check: 'slow', checkTimeoutMs: 45000 }, { home: tmp(), shellPath: null, spawnImpl: () => ({ status: null, error, stdout: '' }) });
  assert.equal(result.code, null);
  assert.match(result.text, /45 秒の上限/); assert.match(result.text, /--timeout/); assert.doesNotMatch(result.text, /bash.exe/);
});
test('addCheck --timeout stores checkTimeoutMs, probes with it, and rejects out-of-range values', () => {
  const home = tmp(), probed = [];
  const row = addCheck({ home, now, session: 'slow-session', check: 'node slow.mjs', label: '遅い check', deadline: '+24h', timeout: '180',
    probe: r => { probed.push(r.checkTimeoutMs); return { code: 1, text: '未達' }; } });
  assert.equal(row.checkTimeoutMs, 180000); assert.deepEqual(probed, [180000]);
  assert.equal(readLedger(ledgerFile(home)).at(-1).checkTimeoutMs, 180000);
  assert.equal('checkTimeoutMs' in addCheck({ home, now, session: 'plain', check: 'x', label: 'x', deadline: '+24h' }), false);
  for (const timeout of ['0', 'soon']) assert.throws(() => addCheck({ home, now, session: 'bad', check: 'x', label: 'x', deadline: '+24h', timeout }), /--timeout/);
});

test('addCheck --timeout は MAX_CHECK_TIMEOUT_MS を超える値を上限に丸める', () => {
  const home = tmp(), probed = [];
  const clamped = addCheck({ home, now, session: 'clamped', check: 'x', label: '超過 test', deadline: '+24h', timeout: '999',
    probe: r => { probed.push(r.checkTimeoutMs); return { code: 1, text: '未達' }; } });
  assert.equal(clamped.checkTimeoutMs, MAX_CHECK_TIMEOUT_MS);
  assert.deepEqual(probed, [MAX_CHECK_TIMEOUT_MS]);
  assert.equal(readLedger(ledgerFile(home)).at(-1).checkTimeoutMs, MAX_CHECK_TIMEOUT_MS);
});
test('isFleetMailCheck は auto-progress-fleet-mail-check.mjs と fleet-mail.mjs --sent-status を検出する', () => {
  assert.equal(isFleetMailCheck('auto-progress-fleet-mail-check.mjs --mail x'), true);
  assert.equal(isFleetMailCheck('node tools/fleet-mail.mjs --sent-status mail-1'), true);
  assert.equal(isFleetMailCheck('node tools/fleet-mail.mjs --sent-status'), true);
  assert.equal(isFleetMailCheck('node foo.mjs'), false);
  assert.equal(isFleetMailCheck('fleet-mail.mjs --list'), false);
  assert.equal(isFleetMailCheck(''), false);
});

test('resolveCheckTimeout: fleet-mail check の既定は FLEET_MAIL_CHECK_TIMEOUT_MS (210000)', () => {
  // auto-progress-fleet-mail-check.mjs の行（checkTimeoutMs なし）→ 210000
  assert.equal(resolveCheckTimeout({ check: 'auto-progress-fleet-mail-check.mjs --mail x' }), FLEET_MAIL_CHECK_TIMEOUT_MS);
  // fleet-mail.mjs --sent-status → 210000
  assert.equal(resolveCheckTimeout({ check: 'node tools/fleet-mail.mjs --sent-status mail-1' }), FLEET_MAIL_CHECK_TIMEOUT_MS);
  // 明示 checkTimeoutMs があればそれを優先
  assert.equal(resolveCheckTimeout({ check: 'auto-progress-fleet-mail-check.mjs --mail x', checkTimeoutMs: 45000 }), 45000);
  // 無関係なコマンドは従来どおり 30000
  assert.equal(resolveCheckTimeout({ check: 'node foo.mjs' }), CHECK_TIMEOUT_MS);
});

test('resolveCheckTimeout: fleet-mail check でも明示 timeout は MAX_CHECK_TIMEOUT_MS に丸められる', () => {
  assert.equal(resolveCheckTimeout({ check: 'auto-progress-fleet-mail-check.mjs --mail x', checkTimeoutMs: 999999 }), MAX_CHECK_TIMEOUT_MS);
});

test('WeChat counts current/previous month only, inclusive since, ignores empty/invalid/unrelated data without exposing text', () => {
  const home = tmp(), dir = path.join(home, '.claude', 'line-openchat'); fs.mkdirSync(dir, { recursive: true });
  const since = '2026-09-30T12:30:00Z';
  const valid = { chat: 'WeChat group', receivedAt: since, text: 'PRIVATE BODY' };
  fs.writeFileSync(path.join(dir, '2026-09.jsonl'), JSON.stringify(valid));
  fs.writeFileSync(path.join(dir, '2026-10.jsonl'), ['broken', 'null', JSON.stringify({ ...valid, receivedAt: '2026-10-22T00:00:00Z' }), ...[
    { chat: 'Other' }, { text: ' ' }, { receivedAt: 'bad' }, { receivedAt: '2026-09-29T00:00:00Z' }
  ].map(patch => JSON.stringify({ ...valid, ...patch }))].join('\n'));
  const result = checkArrivals({ home, since, now: new Date(now) });
  assert.deepEqual(result, { code: 0, text: 'WeChat 着信 2件・最終 2026-10-22T00:00:00.000Z' });
  assert.equal(checkArrivals({ home, since: '2026-10-23', now: new Date(now) }).code, 1);
  assert.throws(() => checkArrivals({ home, since: 'bad' }));
});
test('WeChat handles January rollover and filesystem errors distinctly', () => {
  const home = tmp(), dir = path.join(home, '.claude', 'line-openchat'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '2026-12.jsonl'), JSON.stringify({ chat: 'WeChat', receivedAt: '2026-12-31T12:00:00Z', text: 'private' }));
  assert.equal(checkArrivals({ home, now: new Date(2027, 0, 2) }).code, 0);
  fs.mkdirSync(path.join(dir, '2027-01.jsonl'));
  assert.throws(() => checkArrivals({ home, now: new Date(2027, 0, 2) }));
});
test('watch budget prioritizes checks and leaves room before hourly trigger', async () => {
  const home = tmp(); register(home);
  writeLedger(ledgerFile(home), [...readLedger(ledgerFile(home)), { sessionId: 'legacy', status: 'open', promise: 'old', ts: new Date(now - 86400000).toISOString() }]);
  let elapsed = 0, checks = 0;
  await watch({ home, now, io: { ...baseIo, clock: () => now + elapsed,
    executeCheck: () => { checks++; elapsed = 24 * 60000; return { code: 1, text: '未達' }; },
    transcriptEvidence: () => assert.fail('legacy must stop with insufficient time') } });
  assert.equal(checks, 1);
});
test('digest: hundreds of rows across three categories are all delivered in 1800-char chunks', async () => {
  const home = tmp(), messages = [];
  const rows = Array.from({ length: 200 }, (_, i) => ({ sessionId: `s${i}`, promise: '長い約束'.repeat(100), status: i % 3 === 0 ? 'done' : i % 3 === 1 ? 'waiting_user' : 'open',
    ts: new Date(now - 1000).toISOString(), doneAt: new Date(now).toISOString(), nextKim: i % 3 === 1 ? '判断してください'.repeat(100) : 'なし' }));
  const io = { readLedger: () => rows, notify: async text => { messages.push(text); return { delivered: 'dm' }; } };
  // 2026-11-04 仕様変更: 全200件を数え、名前の羅列・分割をやめて1通に要約する。
  const result = await digest({ home, now, slot: '朝', io });
  assert.equal(result.count, 200);
  assert.equal(result.parts, 1);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /完了 67件/);
  assert.match(messages[0], /あなたの返事待ち/);
  assert.match(messages[0], /ほか 190件/);
  assert.equal((messages[0].match(/nextKim:/g) || []).length, 10);
  assert.equal((await digest({ home, now: now + 3600000, slot: '朝', io })).sent, false);
});

test('resolveCheckShell selects Git Bash in candidate order and honors override', () => {
  const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local' };
  const candidates = [path.win32.join(env.ProgramFiles, 'Git', 'bin', 'bash.exe'),
    path.win32.join(env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe'),
    path.win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')];
  candidates.forEach((expected, index) => {
    assert.equal(resolveCheckShell({ platform: 'win32', env, exists: candidate => candidates.slice(index).includes(candidate) }), expected);
  });
  assert.equal(resolveCheckShell({ platform: 'win32', env: { ...env, ORGIAST_CHECK_SHELL: 'custom-bash' }, exists: () => assert.fail('override must win') }), 'custom-bash');
  assert.equal(resolveCheckShell({ platform: 'win32', env, exists: () => false }), null);
  assert.equal(resolveCheckShell({ platform: 'win32', env: {}, exists: () => assert.fail('no candidate') }), null);
  assert.equal(resolveCheckShell({ platform: 'linux', env: { ORGIAST_CHECK_SHELL: 'custom-bash' }, exists: () => assert.fail('non-Windows') }), null);
});
test('executeCheck invokes explicit Bash without shell and preserves execution options', () => {
  const home = tmp(), check = 'gh pr view 1145 --jq .state | grep -q MERGED';
  assert.deepEqual(executeCheck({ check, checkCwd: home }, { home, shellPath: 'git-bash', spawnImpl: (shell, args, opts) => {
    assert.equal(shell, 'git-bash'); assert.deepEqual(args, ['-c', check]);
    assert.equal(Object.hasOwn(opts, 'shell'), false); assert.equal(opts.cwd, home);
    assert.equal(opts.timeout, NETWORK_CHECK_TIMEOUT_MS); assert.equal(opts.maxBuffer, CHECK_MAX_BUFFER_BYTES);
    assert.equal(opts.windowsHide, true); assert.equal(opts.encoding, 'utf8'); assert.equal(opts.env.ORGIAST_HOME, home);
    return { status: 1, stdout: '' };
  } }), { code: 1, stdout: '', text: '未達', stderr: '' });
});
test('executeCheck with null shell retains the shell:true invocation', () => {
  executeCheck({ check: 'check command' }, { shellPath: null, spawnImpl: (...args) => {
    assert.equal(args.length, 2); assert.equal(args[0], 'check command'); assert.equal(args[1].shell, true);
    return { status: 0, stdout: 'ok' };
  } });
});
for (const { code, allowMet, accepted } of [
  { code: 1, accepted: true }, { code: 0, accepted: false },
  { code: 0, allowMet: true, accepted: true }, { code: null, accepted: false }, { code: 2, accepted: false },
]) {
  test(`addCheck probe code=${code} allowMet=${!!allowMet}`, () => {
    const home = tmp(); register(home);
    const file = ledgerFile(home), before = fs.readFileSync(file, 'utf8');
    const cwd = home;
    const add = () => addCheck({ home, now: now + 1, session: 'session', check: 'check command', label: 'test', deadline: '+24h', cwd, allowMet,
      probe: row => { assert.deepEqual(row, { check: 'check command', checkCwd: cwd, cwd }); return { code, text: 'probe result' }; } });
    if (accepted) { add(); assert.equal(readLedger(file).length, 2); }
    else {
      assert.throws(add, code === 0 ? /既に達成.*probe result/ : /この PC で実行できません.*probe result/);
      assert.equal(fs.readFileSync(file, 'utf8'), before);
    }
  });
}

test('check completion requires inbox read-back and does not retry after success', async () => {
 const home = tmp(); register(home);
 let calls = 0;
 const io = { ...baseIo, executeCheck: () => ({ code: 0, text: '完了' }),
   notifyOwner: () => assert.fail('must bypass owner DM policy'),
   addKimInboxItem: async (home, options) => { calls++; return addItem(home, options); } };
 await watch({ home, now, io });
 await watch({ home, now, io });
 assert.equal(calls, 1);
 assert.equal(readLedger(ledgerFile(home))[0].checkNotifiedResult, 'done');
});

test('missing Discord and quiet hours do not suppress overdue nextClaude resume', async () => {
  const home = tmp();
  const later = Date.parse('2026-11-04T16:00:00Z');
  addCheck({ home, now: later - 2 * 3600000, session: 'quiet-check', check: 'x', label: '本文作成確認', deadline: '+1h', nextClaude: '承認用の本文を作る' });
  let resumes = 0;
  const io = { ...baseIo, clock: () => later, executeCheck: () => ({ code: resumes ? 0 : 1, text: resumes ? '本文作成済み' : '未達' }),
    resume: async () => { resumes++; return { outcome: 'done', reason: '本文作成済み' }; }, notifyOwner: () => assert.fail('no Discord') };
  const summary = await watch({ home, now: later, io });
  assert.deepEqual(summary.errors, []);
  const [row] = readLedger(ledgerFile(home));
  assert.equal(resumes, 1); assert.equal(row.status, 'done'); assert.match(row.resumeOutcome, /^done:/);
});

test('missing or mismatched read-back leaves completion unnotified and retries without rerunning check', async () => {
  const home = tmp(); register(home); let checks = 0, readback = false;
  const io = { ...baseIo, executeCheck: () => { checks++; return { code: 0, text: '達成' }; },
    notifyOwner: () => assert.fail('no Discord'), listKimInboxItems: home => readback ? listItems(home) : [] };
  const first = await watch({ home, now, io });
  assert.match(first.errors.join(), /read-back failed/);
  const [failed] = readLedger(ledgerFile(home));
  assert.equal(failed.status, 'done'); assert.equal(failed.checkNotifiedResult, undefined); assert.equal(failed.doneNotifiedAt, undefined);
  readback = true; await watch({ home, now, io }); await watch({ home, now, io });
  assert.equal(checks, 1); assert.equal(listItems(home).length, 1);
  assert.equal(readLedger(ledgerFile(home))[0].checkNotifiedResult, 'done');
});

test('legacy false notification flags including doneNotifiedAt are recovered once with distinct receipts', async () => {
  const home = tmp();
  const base = { status: 'done', ts: '2026-10-29T00:00:00Z', doneAt: '2026-10-30T03:00:00Z', check: 'never execute', checkResult: 'done', checkNotifiedResult: 'done', doneNotifiedAt: '2026-11-04T05:00:00Z', checkText: '達成' };
  writeLedger(ledgerFile(home), ['job-1', 'job-2'].map(sessionId => ({ ...base, sessionId, label: '同じ見出し' })));
  const io = { ...baseIo, executeCheck: () => assert.fail('must not rerun completed checks'), notifyOwner: () => assert.fail('no Discord') };
  await watch({ home, now, io }); await watch({ home, now, io });
  const items = listItems(home); assert.equal(items.length, 2);
  const rows = readLedger(ledgerFile(home)); assert.notEqual(rows[0].doneInboxId, rows[1].doneInboxId);
  assert.ok(rows.every(row => row.checkNotifiedResult === 'done' && row.doneInboxVerifiedAt));
  markSeen(home, items[0].id);
  // Simulate a crash after inbox persistence but before the receipt reaches the ledger.
  writeLedger(ledgerFile(home), rows.map(({ doneInboxId, doneInboxVerifiedAt, ...row }) => row));
  await watch({ home, now, io });
  assert.equal(listItems(home).length, 2);
  assert.equal(listItems(home).find(item => item.id === items[0].id).status, 'seen');
});

test('ledger failure after delivery retains inbox and retries the receipt without duplicates', async () => {
  const home = tmp(); register(home); let writes = 0;
  const io = { ...baseIo, executeCheck: () => ({ code: 0, text: '達成' }), notifyOwner: () => assert.fail('no Discord'),
    writeLedger: (file, rows) => { if (++writes === 2) throw new Error('receipt write failed'); writeLedger(file, rows); } };
  assert.match((await watch({ home, now, io })).errors.join(), /receipt write failed/);
  assert.equal(readLedger(ledgerFile(home))[0].checkNotifiedResult, undefined);
  assert.equal(listItems(home).length, 1);
  await watch({ home, now, io: { ...io, writeLedger, executeCheck: () => assert.fail('already done') } });
  assert.equal(readLedger(ledgerFile(home))[0].checkNotifiedResult, 'done');
  assert.equal(listItems(home).length, 1);
});

test('ask file 全文を保存し、人待ちは期限後も追跡し定期通知する', async () => {
  const home = tmp(), askFile = path.join(home, 'ask.txt');
  const ask = 'Google アカウントで開いてください。\nスクリプト URL を貼ってください。';
  fs.writeFileSync(askFile, ask);
  writeLedger(ledgerFile(home), [{ ts: new Date(now - 1).toISOString(), sessionId: 'human', status: 'open', nextKim: 'URL を貼る' }]);
  addCheck({ home, now, session: 'human', check: 'node check.mjs', label: '清掃報告GAS URL待ち', deadline: '+24h', askFile });
  const messages = [];
  const io = { ...baseIo, executeCheck: () => ({ code: 1, text: '未達' }), notifyOwner: async (_, text) => { messages.push(text); return { delivered: 'inbox' }; } };
  for (const hours of [6, 24, 27]) await watch({ home, now: now + hours * 3600000, io });
  assert.equal(readLedger(ledgerFile(home))[0].status, 'superseded');
  assert.equal(readLedger(ledgerFile(home)).at(-1).status, 'overdue');
  assert.equal(messages.length, 3);
  for (const message of messages) assert.ok(message.includes(ask));
  assert.equal(readLedger(ledgerFile(home)).at(-1).ask, ask);
  assert.doesNotMatch(fs.readFileSync(path.join(home, '.claude', 'next-session.md'), 'utf8'), /check の実行ログ/);
});

 test('人待ちで ask がなければ promise を全文表示する', () => {
   const promise = 'URL を受け取ったら修正します。\n対象の URL を貼ってください。';
   const text = pendingAction({ label: 'URL待ち', promise, nextKim: '返信' });
   assert.ok(text.includes(promise));
   assert.doesNotMatch(text, /check の実行ログ/);
   assert.ok(pendingAction({ label: '確認', nextClaude: '再試行', ask: '承認してください' }).includes('承認してください'));
 });

test('CLI --ask-file を ledger の ask に渡す（欠落ファイルでは登録しない）', () => {
 const home = tmp(), askFile = path.join(home, 'request.txt');
 fs.writeFileSync(askFile, '依頼全文\n二行目');
 const args = ['tools/auto-progress.mjs', '--add-check', '--session', 'cli', '--check', 'node -e "process.exit(1)"', '--deadline', '+7d', '--label', '承認待ち', '--ask-file', askFile];
 const env = { ...process.env, HOME: home, ORGIAST_HOME: home };
 const result = spawnSync(process.execPath, args, { env, encoding: 'utf8' });
 assert.equal(result.status, 0, result.stderr);
 assert.equal(readLedger(ledgerFile(home))[0].ask, '依頼全文\n二行目');
 fs.unlinkSync(askFile);
 assert.equal(spawnSync(process.execPath, args, { env, encoding: 'utf8' }).status, 2);
 assert.equal(readLedger(ledgerFile(home)).length, 1);
});

test('preflightCheck: $env: を二重引用符で使う check は静的検査で拒否される', () => {
  const home = os.tmpdir();
  const badCheck = 'powershell -NoProfile -Command "if ((Get-Item $env:USERPROFILE\\.claude\\logs\\x.log -ErrorAction Stop).LastWriteTime -ge [datetime]\'2026-10-28 02:00\') { exit 0 } else { exit 1 }"';
  const pf = preflightCheck({ check: badCheck }, { home });
  assert.equal(pf.ok, false);
  assert.equal(pf.preflight, 'static_error');
  assert.match(pf.text, /\$env:/);
});

test('preflightCheck: --force-check で静的検査をスキップできる', () => {
  const home = os.tmpdir();
  const badCheck = 'powershell -NoProfile -Command "if ((Get-Item $env:USERPROFILE\\.claude\\logs\\x.log -ErrorAction Stop).LastWriteTime -ge [datetime]\'2026-10-28 02:00\') { exit 0 } else { exit 1 }"';
  const pf = preflightCheck({ check: badCheck }, { home, forceCheck: true });
  assert.notEqual(pf.preflight, 'static_error');
});

test('isSquashUnsafeLandingCheck: squash 後に残らない SHA・件名の着地判定を検出する', () => {
  assert.equal(isSquashUnsafeLandingCheck('git merge-base --is-ancestor d5242ab0 origin/main'), true);
  assert.equal(isSquashUnsafeLandingCheck("git log origin/main --format=%s | grep -q 'reject PR merge approval asks'"), true);
  assert.equal(isSquashUnsafeLandingCheck("git log origin/main --format=%s | grep -qF '(#2729)'"), false);
  assert.equal(isSquashUnsafeLandingCheck('gh pr view 2729 --json state -q .state | grep -qx MERGED'), false);
  assert.equal(isSquashUnsafeLandingCheck('test -f completed.json'), false);
});

test('preflightCheck: squash 非対応の着地判定を拒否し --force-check では迂回できる', () => {
  const check = 'git merge-base --is-ancestor d5242ab0 origin/main';
  const rejected = preflightCheck({ check }, { spawnImpl: () => assert.fail('静的拒否の前に実行してはならない') });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.preflight, 'static_error');
  assert.match(rejected.text, /永久に未達/);
  const forced = preflightCheck({ check }, { forceCheck: true, spawnImpl: () => ({ status: 1, stdout: '', stderr: '' }) });
  assert.equal(forced.ok, true);
  assert.equal(forced.preflight, 'unmet');
});

test('preflightCheck: 未達 check(exit 1・stderr無し)はそのまま通る', () => {
  const home = os.tmpdir();
  const pf = preflightCheck({ check: 'exit 1' }, { home });
  assert.equal(pf.ok, true);
  assert.equal(pf.preflight, 'unmet');
});

test('hasBashEnvExpansion / hasCheckError は期待どおり判定する', () => {
  assert.equal(hasBashEnvExpansion('powershell -Command "$env:USERPROFILE"'), true);
  assert.equal(hasBashEnvExpansion('printf hello'), false);
  assert.equal(hasBashEnvExpansion('echo \\$env:USERPROFILE'), false);
  assert.equal(hasCheckError('bash: command not found: foo'), true);
  assert.equal(hasCheckError('ok'), false);
  assert.equal(CHECK_ERROR_PATTERNS.length >= 5, true);
});

test('preflightCheck: タイムアウトは trial_timeout として通す', () => {
  const home = tmp();
  const pf = preflightCheck({ check: 'slow-command', checkTimeoutMs: 100 }, { home,
    spawnImpl: () => ({ status: null, error: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }), stdout: '', stderr: '' }) });
  assert.equal(pf.ok, true);
  assert.equal(pf.preflight, 'trial_timeout');
  assert.match(pf.text, /上限を超えました/);
});

test('preflightCheck: コマンド不在など構文エラーは trial ではなく exec_error で拒否', () => {
  const home = tmp();
  assert.equal(preflightCheck({ check: 'nonexistent-command-that-fails' }, { home }).preflight, 'exec_error');
  const pf = preflightCheck({ check: 'exit 127' }, { home, spawnImpl: () => ({ status: 127, stdout: '', stderr: 'command not found' }) });
  assert.equal(pf.ok, false);
  assert.equal(pf.preflight, 'exec_error');
});


test('preflightCheck: scratchpad・.scratch・tmp を読むスクリプトは実行前に拒否する', () => {
  const home = tmp();
  const references = [
    'C:/Users/test/AppData/Local/Temp/claude/session/scratchpad/state.json',
    String.raw`C:\Users\test\APPDATA\LOCAL\TEMP\CLAUDE\session\state.json`,
    String.raw`C:\\Users\\test\\NIGHTLY-REPO\\.SCRATCH\\state.json`,
    '/TMP/session/state.json',
  ];
  for (const extension of ['mjs', 'js', 'ps1', 'py']) {
    const file = `check state.${extension}`;
    for (const reference of references) {
      fs.writeFileSync(path.join(home, file), `readFile(${JSON.stringify(reference)})`);
      for (const quote of ['"', "'"]) {
        const result = preflightCheck({ check: `node ${quote}${file}${quote}`, checkCwd: home }, { home, forceCheck: true });
        assert.equal(result.ok, false, `${extension}: ${reference}`);
        assert.equal(result.preflight, 'session_state');
        assert.match(result.text, /外部の一次情報/);
        assert.match(result.text, /2026-11-06 実害/);
      }
    }
  }
});

test('preflightCheck: 公開 URL を fetch するだけのスクリプトは通る', () => {
  const home = tmp(), file = path.join(home, 'public-check.mjs');
  fs.writeFileSync(file, "const response = await fetch('https://example.com/jobs'); process.exit(response.ok ? 0 : 1);\n");
  // Stub only the HTTP transport so the test does not depend on network availability.
  const stub = 'data:text/javascript,globalThis.fetch=async()=>({ok:false})';
  const result = preflightCheck({ check: `"${process.execPath}" --import "${stub}" "${file}"` }, { home });
  assert.equal(result.ok, true, result.text);
  assert.equal(result.preflight, 'unmet');
});

test('CLI: --allow-session-state だけが中間状態の検査を解除する', () => {
  const home = tmp(), file = path.join(home, 'session-check.mjs');
  fs.writeFileSync(file, "import fs from 'node:fs'; try { fs.readFileSync('/tmp/auto-progress-missing-state.json'); } catch {} process.exit(1);\n");
  const args = ['--add-check', '--session', 'session-state', '--check', `"${process.execPath}" "${file}"`, '--deadline', '+24h', '--label', '中間状態確認'];
  const previousHome = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = home;
  try {
    for (const flags of [[], ['--force-check']]) {
      assert.throws(() => main([...args, ...flags]), /セッションが落ちると/);
      assert.equal(readLedger(ledgerFile(home)).length, 0);
    }
    assert.equal(main([...args, '--allow-session-state']).sessionId, 'session-state');
    assert.equal(readLedger(ledgerFile(home)).length, 1);
  } finally {
    if (previousHome === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = previousHome;
  }
});


test('CLI: --force-check は $env: を含む未達の check の静的検査を飛ばして登録する', () => {
  const home = tmp();
  const check = `"${process.execPath}" -e "process.exit(1)" "$env:USERPROFILE"`;
  const args = ['--add-check', '--session', 'force-unmet', '--check', check, '--deadline', '+24h', '--label', '未達の確認'];
  const previousHome = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = home;
  try {
    assert.equal(hasBashEnvExpansion(check), true);
    assert.throws(() => main(args), /\$env:/);
    assert.equal(readLedger(ledgerFile(home)).length, 0);
    const row = main([...args, '--force-check']);
    assert.equal(row.status, 'open');
    assert.equal(readLedger(ledgerFile(home)).length, 1);
    assert.equal(readLedger(ledgerFile(home))[0].check, check);
  } finally {
    if (previousHome === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = previousHome;
  }
});

test('CLI: --force-check だけでは scratchpad 参照を登録できない', () => {
  const home = tmp(), file = path.join(home, 'scratchpad-check.mjs');
  fs.writeFileSync(file, "import fs from 'node:fs'; fs.writeFileSync(new URL('./executed', import.meta.url), 'called'); fs.readFileSync('C:/Users/test/AppData/Local/Temp/claude/session/scratchpad/state.json'); process.exit(1);\n");
  const previousHome = process.env.ORGIAST_HOME;
  process.env.ORGIAST_HOME = home;
  try {
    assert.throws(() => main(['--add-check', '--force-check', '--session', 'force-scratchpad', '--check', `"${process.execPath}" "${file}"`, '--deadline', '+24h', '--label', '中間状態確認']), /セッションが落ちると/);
    assert.equal(readLedger(ledgerFile(home)).length, 0);
    assert.equal(fs.existsSync(path.join(home, 'executed')), false);
  } finally {
    if (previousHome === undefined) delete process.env.ORGIAST_HOME;
    else process.env.ORGIAST_HOME = previousHome;
  }
});

process.env.ORGIAST_AUTO_RESUME = '1';

test('executeCheck reports an output overflow as the buffer bound, not as a shell failure', () => {
  const error = Object.assign(new Error('spawnSync C:\Program Files\Git\bin\bash.exe ENOBUFS'), { code: 'ENOBUFS' });
  const result = executeCheck({ check: 'gh run view --log' }, { home: tmp(), shellPath: null, spawnImpl: () => ({ status: null, error, stdout: '' }) });
  assert.equal(result.code, null);
  assert.equal(result.overflowed, true);
  assert.match(result.text, /判定不能/);
  assert.match(result.text, /4MB の上限/);
  assert.match(result.text, /tail -c/);
  assert.doesNotMatch(result.text, /ENOBUFS/);
  assert.doesNotMatch(result.text, /bash\.exe/);
});

test('checkPromise treats an output overflow as unknown, not as a failed check', async () => {
  const home = tmp();
  const row = { check: 'gh run view --log', label: '出力の多い check', deadlineAt: new Date(now + 86400000).toISOString(), status: 'open' };
  const changes = {};
  await checkPromise(row, { home, now, patch: (_, next) => Object.assign(changes, next), suppressNotices: true,
    io: { executeCheck: () => ({ code: null, overflowed: true, stdout: '', text: '判定不能: check の出力が 4MB の上限を超えました' }) } });
  assert.equal(changes.checkResult, 'unknown');
  assert.equal(changes.verdict, 'check_unknown');
});

test('checkPromise treats a repeated transient network failure as unknown', async () => {
  const home = tmp();
  const row = { check: 'git fetch origin main', label: 'network check', deadlineAt: new Date(now + 86400000).toISOString(), status: 'open' };
  const changes = {};
  await checkPromise(row, { home, now, patch: (_, next) => Object.assign(changes, next), suppressNotices: true,
    io: { executeCheck: () => ({ code: null, networkTransient: true, stdout: '', text: '判定不能: ネットワーク一過性エラー（1回再試行後）' }) } });
  assert.equal(changes.checkResult, 'unknown');
  assert.equal(changes.verdict, 'check_unknown');
});

test('executeCheck gives checks a buffer large enough for gh/git logs', () => {
  let seen = null;
  executeCheck({ check: 'gh run view --log' }, { home: tmp(), shellPath: null, spawnImpl: (_, options) => { seen = options.maxBuffer; return { status: 0, stdout: 'ok' }; } });
  assert.equal(seen, CHECK_MAX_BUFFER_BYTES);
  assert.ok(seen >= 1024 * 1024);
});
