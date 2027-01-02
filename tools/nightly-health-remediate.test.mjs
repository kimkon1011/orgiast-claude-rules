import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { anomalyFingerprint, normalizeMessage, runRemediation } from './nightly-health-remediate.mjs';
import * as selfHealed from './lib/remediate-playbooks/self-healed.mjs';
import * as failover from './lib/remediate-playbooks/failover-succeeded.mjs';
import * as contention from './lib/remediate-playbooks/log-write-contention.mjs';
import * as hung from './lib/remediate-playbooks/hung-task-stop.mjs';

test('fingerprint ignores changing timestamps and counts', () => {
  const a = anomalyFingerprint({ label: 'job', message: '2026-09-10 07:00 error 12' });
  const b = anomalyFingerprint({ label: 'job', message: '2026-09-11 08:00 error 99' });
  assert.equal(a, b); assert.match(normalizeMessage('x 42'), /<n>/);
});

test('self-healed and failover playbooks require a later success', async () => {
  assert.equal(await selfHealed.match({ expectation: { successPattern: 'open=0' }, logTail: 'ERROR aborted\nopen=0' }), true);
  assert.equal(await failover.match({ logTail: 'ERROR 429\n[failover] groq -> deepseek\nOK done' }), true);
});

test('hung-task-stop does not stop the dialog watcher for a detected-dialog anomaly', async () => {
  const stale = { state: 'Running', lastRunTime: new Date(Date.now() - 60 * 60000).toISOString() };
  const context = { now: Date.now(), tasks: { get: async () => stale } };
  const base = { label: '操作を止める画面', expectation: { task: 'OrgiastStuckDialogWatch', maxRunHours: 0.17 } };
  assert.equal(await hung.match({ ...base, type: 'stuck_dialog' }, context), false);
  assert.equal(await hung.match({ ...base, type: 'task_missed' }, context), true);
});

test('log contention recognizes appendLineWithRetry migration', async () => {
  const a = { message: 'EBUSY', expectation: { tool: 'x.mjs' } };
  assert.equal((await contention.apply(a, { readRepoFile: () => 'appendLineWithRetry(file, line)' })).outcome, 'fixed');
});

function makeHome(t, input, ledger = []) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'remediate-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  if (input !== undefined) fs.writeFileSync(path.join(home, '.claude', '.nightly-health-last.json'), JSON.stringify(input));
  if (ledger.length) fs.writeFileSync(path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl'), `${ledger.map(JSON.stringify).join('\n')}\n`);
  return home;
}

async function captureConsole(fn) {
  const lines = [], original = console.log; console.log = (...args) => lines.push(args.join(' '));
  try { return { value: await fn(), lines }; } finally { console.log = original; }
}

async function captureConsoleError(fn) {
  const lines = [], original = console.error; console.error = (...args) => lines.push(args.join(' '));
  try { return { value: await fn(), lines }; } finally { console.error = original; }
}

test('記録の失敗で全体を落とさない: ログ追記が失敗しても複数異常を最後まで処理し通知まで到達する', async (t) => {
  const home = makeHome(t, { anomalies: [
    { label: 'esc', message: 'x', laneReason: 'テスト' },
    { label: 'd1', message: 'y' },
    { label: 'd2', message: 'z' }
  ] });
  fs.writeFileSync(path.join(home, '.claude', 'logs'), '');
  let notifications = 0;
  const { value: { value: result, lines }, lines: warnings } = await captureConsoleError(() => captureConsole(() => runRemediation({ noWait: true,
    home, playbooks: [], maxCodex: 0, notify: async () => notifications++, decision: () => {}
  })));
  assert.equal(result.escalated.length, 1);
  assert.equal(result.deferred.length, 0);
  assert.equal(result.budgetSkipped.length, 2);
  const ledger = fs.readFileSync(path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(ledger.length, 3);
  assert.equal(notifications, 1);
  assert.equal(fs.existsSync(path.join(home, '.claude', '.nightly-health-remediate-state.json')), true);
  assert.equal(warnings.filter((line) => line.startsWith('WARN ログ追記失敗: ')).length, 3);
  assert.deepEqual(lines.slice(0, 3), ledger.map((row) => `${row.ranAt} ${row.outcome} ${row.label}`));
});

test('dry-run reports PLAN for a matching playbook and never calls apply or notification', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'x', message: 'bad' }] });
  let applied = 0, notified = 0;
  const pb = { name: 'test', match: async () => true, apply: async () => { applied++; return { outcome: 'fixed' }; }, verify: async () => true };
  const { value: result, lines } = await captureConsole(() => runRemediation({ noWait: true, home, dryRun: true, json: false, playbooks: [pb], notify: async () => notified++ }));
  assert.equal(applied, 0); assert.equal(notified, 0); assert.equal(result.plan[0].action, 'playbook=test');
  assert.match(lines.join('\n'), /PLAN x: playbook=test/);
  assert.match(lines.at(-1), /deferred=0/);
});

test('repair limit defers without decision or notification', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'limit', message: 'bad' }] });
  let decisions = 0, notifications = 0;
  const result = await runRemediation({ noWait: true, home, playbooks: [], maxCodex: 0, decision: () => decisions++, notify: async () => notifications++ });
  assert.equal(result.deferred.length, 0); assert.equal(result.budgetSkipped.length, 1); assert.equal(result.escalated.length, 0);
  assert.equal(decisions, 0); assert.equal(notifications, 0);
});

test('open PR defers, while merged or closed PR allows retry', async (t) => {
  const now = new Date('2026-09-10T12:00:00Z');
  const anomaly = { label: 'pr-case', message: 'bad' }, fingerprint = anomalyFingerprint(anomaly);
  const ledger = [{ fingerprint, label: anomaly.label, outcome: 'pr', ranAt: '2026-09-08T12:00:00Z' }];
  const openHome = makeHome(t, { anomalies: [anomaly] }, ledger);
  const open = await runRemediation({ noWait: true, home: openHome, now, dryRun: true, json: true, playbooks: [], run: () => ({ status: 0, stdout: '[{"url":"https://example.test/pr/1"}]', stderr: '' }) });
  assert.equal(open.plan[0].action, 'deferred'); assert.match(open.plan[0].reason, /PRがopen/);

  const mergedHome = makeHome(t, { anomalies: [anomaly] }, ledger);
  const merged = await runRemediation({ noWait: true, home: mergedHome, now, dryRun: true, json: true, playbooks: [], run: () => ({ status: 0, stdout: '[]', stderr: '' }) });
  assert.equal(merged.plan[0].action, 'codex');
});

test('third recurrence after two deferred or PR outcomes escalates', async (t) => {
  const now = new Date('2026-09-10T12:00:00Z');
  const anomaly = { label: 'repeat', message: 'bad' }, fingerprint = anomalyFingerprint(anomaly);
  const home = makeHome(t, { anomalies: [anomaly] }, [
    { fingerprint, outcome: 'deferred', ranAt: '2026-09-04T12:00:00Z' },
    { fingerprint, outcome: 'deferred', ranAt: '2026-09-06T12:00:00Z' }
  ]);
  const result = await runRemediation({ noWait: true, home, now, dryRun: true, json: true, playbooks: [] });
  assert.equal(result.plan[0].action, 'escalate'); assert.match(result.plan[0].reason, /2回以上/);
});

test('missing and empty anomaly caches print an explicit ok line', async (t) => {
  const missing = makeHome(t, undefined);
  const missingOutput = await captureConsole(() => runRemediation({ noWait: true, home: missing }));
  assert.deepEqual(missingOutput.lines, ['ok:異常なし（キャッシュなし）']);
  const empty = makeHome(t, { ranAt: '2026-09-10T06:30:00Z', anomalies: [] });
  const emptyOutput = await captureConsole(() => runRemediation({ noWait: true, home: empty }));
  assert.deepEqual(emptyOutput.lines, ['ok:異常なし（2026-09-10T06:30:00Z）']);
});

test('playbook exception is recorded and the next anomaly is still processed', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'one', message: 'bad one' }, { label: 'two', message: 'bad two' }] });
  const pb = { name: 'broken', match: async () => { throw new Error(`token=${'s'.repeat(30)}`); } };
  const result = await runRemediation({ noWait: true, home, playbooks: [pb], notify: async () => {} });
  assert.equal(result.playbookErrors.length, 2);
  assert.equal(result.playbookErrors.every((row) => row.outcome === 'playbook-error'), true);
  assert.equal(JSON.stringify(result).includes('s'.repeat(30)), false);
  const ledger = fs.readFileSync(path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl'), 'utf8');
  assert.equal((ledger.match(/playbook-error/g) || []).length, 2);
});

test('any nonzero codex exit tries cheap-code once and reports both redacted failures', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'repair', message: 'bad' }] });
  const calls = [];
  const run = (_exe, args) => {
    calls.push(args);
    if (args.some((arg) => String(arg).endsWith('codex-do.mjs'))) return { status: 124, stdout: '', stderr: `codex token=${'a'.repeat(30)}` };
    if (args.some((arg) => String(arg).endsWith('cheap-code.mjs'))) return { status: 7, stdout: '', stderr: `cheap sk-${'b'.repeat(20)}` };
    return { status: 0, stdout: '', stderr: '' };
  };
  const result = await runRemediation({ noWait: true, home, playbooks: [], run, decision: () => {}, notify: async () => {} });
  assert.equal(calls.filter((args) => args.some((arg) => String(arg).endsWith('cheap-code.mjs'))).length, 1);
  assert.match(result.escalated[0].reason, /codex exit 124/);
  assert.match(result.escalated[0].reason, /cheap-code exit 7/);
  assert.equal(result.escalated[0].reason.includes('a'.repeat(30)), false);
  assert.equal(result.escalated[0].reason.includes('b'.repeat(20)), false);
});

test('codex-do が保留(75)なら escalated にせず quota_deferred を台帳に残し、retryAt までは再試行しない', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'repair', message: 'bad' }] });
  const retryAt = Date.now() + 3 * 3600000;
  const calls = [];
  const run = (_exe, args) => {
    calls.push(args);
    if (args.some((arg) => String(arg).endsWith('codex-do.mjs'))) return { status: 75, stdout: `${JSON.stringify({ status: 'deferred', reason: 'codex_cooldown', retryAt })}\n`, stderr: '' };
    if (args.some((arg) => String(arg).endsWith('cheap-code.mjs'))) return { status: 7, stdout: '', stderr: 'cheap failed' };
    return { status: 0, stdout: '', stderr: '' };
  };
  const codexArgs = () => calls.find((args) => args.some((arg) => String(arg).endsWith('codex-do.mjs')));
  const result = await runRemediation({ noWait: true, home, playbooks: [], run, decision: () => {}, notify: async () => {} });
  assert.equal(result.escalated.length, 0);
  assert.equal(result.deferred.length, 1);
  assert.equal(result.deferred[0].outcome, 'quota_deferred');
  assert.equal(result.deferred[0].retryAt, retryAt);
  const args = codexArgs();
  assert.deepEqual(args.slice(args.indexOf('--origin'), args.indexOf('--origin') + 4), ['--origin', 'unattended', '--kind', 'implement']);
  const ledger = fs.readFileSync(path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl'), 'utf8');
  assert.match(ledger, /quota_deferred/);
  // 2日後(重複スキップの1日窓は過ぎる)でも retryAt(3時間後)ではなく… 実時刻の now を未来に進めると retryAt も過ぎるので、
  // ここでは retryAt が未来の間は Codex を呼ばないことだけ確認する: 台帳の ranAt を2日前にして再実行。
  const ledgerFile = path.join(home, '.claude', 'nightly-health-remediate-ledger.jsonl');
  const rows = ledger.trim().split('\n').map(JSON.parse).map((row) => ({ ...row, ranAt: new Date(Date.now() - 2 * 86400000).toISOString() }));
  fs.writeFileSync(ledgerFile, `${rows.map(JSON.stringify).join('\n')}\n`);
  calls.length = 0;
  const second = await runRemediation({ noWait: true, home, playbooks: [], run, decision: () => {}, notify: async () => {} });
  assert.equal(codexArgs(), undefined, 'retryAt 前は codex-do を呼ばない');
  assert.equal(second.deferred.length, 1);
  assert.match(second.deferred[0].reason, /Codex保留中/);
});

test('dead GUI watcher follows registration playbook and verifies heartbeat, no real tasks/notifications', async t => {
  const now = new Date();
  const home = makeHome(t, { anomalies: [{ type: 'watcher_dead', label: '監視停止', message: 'heartbeat 未作成' }] });
  const calls = [];
  const result = await runRemediation({ noWait: true, home, now,
    run: (exe,args) => {
      calls.push([exe,args]);
      assert.equal(exe, process.execPath); assert.match(args[0], /register-stuck-dialog-task\.mjs$/);
      fs.mkdirSync(path.join(home,'.claude/heartbeat'),{recursive:true});
      fs.writeFileSync(path.join(home,'.claude/heartbeat/stuck-dialog-watch.json'),JSON.stringify({ok:true,finishedAt:now.toISOString()}));
      return {status:0,stdout:'',stderr:''};
    }, notify: async () => ({delivered:'mock'}), decision: () => assert.fail('human escalation'),
    taskApi: {get:()=>assert.fail('task get'),start:()=>assert.fail('task start'),stop:()=>assert.fail('task stop')}
  });
  assert.equal(calls.length,1);assert.equal(result.fixed.length,1);assert.equal(result.fixed[0].playbook,'stuck-dialog-watcher');
});

test('budget caps the existing limit and recalculates fallback timeouts', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'budget', message: 'bad' }] });
  let elapsed = 0;
  const calls = [];
  const result = await runRemediation({ noWait: true, home, playbooks: [], budgetMinutes: 10, clock: () => elapsed,
    notify: async () => {}, decision: () => {},
    run: (exe, args, options) => {
      calls.push({ args, options });
      if (args[0]?.endsWith('codex-do.mjs')) {
        elapsed = 2 * 60000;
        return { status: 1, stdout: '', stderr: 'failed' };
      }
      if (args[0]?.endsWith('cheap-code.mjs')) elapsed = 7 * 60000;
      return { status: 0, stdout: '', stderr: '' };
    }
  });
  const codex = calls.find(c => c.args[0]?.endsWith('codex-do.mjs'));
  assert.equal(codex.args[codex.args.indexOf('--timeout') + 1], '420');
  assert.equal(codex.options.timeout, 420000);
  assert.equal(calls.find(c => c.args[0]?.endsWith('cheap-code.mjs')).options.timeout, 300000);
  assert.equal(calls.some(c => c.args.includes('--test')), false);
  assert.equal(result.deferred.length, 1);
  assert.equal(result.escalated.length, 0);
});

test('under five minutes defers without launching and dry-run remains read-only', async (t) => {
  for (const dryRun of [false, true]) {
    const home = makeHome(t, { anomalies: [{ label: 'short', message: 'bad' }] });
    const result = await runRemediation({ noWait: true, home, playbooks: [], budgetMinutes: 4, dryRun,
      run: () => { throw new Error('must not launch'); } });
    assert.equal(dryRun ? result.plan[0].action : result.budgetSkipped[0].outcome, 'deferred');
    assert.equal(result.budgetSkipped.length, dryRun ? 0 : 1);
    if (dryRun) assert.equal(fs.existsSync(path.join(home, '.claude', 'logs')), false);
  }
});

test('default and invalid budget values preserve the 45 minute cap', async (t) => {
  for (const budgetMinutes of [undefined, '', 'bad', -1, 80]) {
    const home = makeHome(t, { anomalies: [{ label: 'cap', message: 'bad' }] });
    let elapsed = 0;
    await runRemediation({ noWait: true, home, playbooks: [], budgetMinutes, clock: () => elapsed,
      run: (exe, args, options) => {
        if (args[0]?.endsWith('codex-do.mjs')) {
          assert.equal(options.timeout, 42 * 60000);
          elapsed = 42 * 60000;
          return { status: 1, stdout: '', stderr: '' };
        }
        assert.ok(!args[0]?.endsWith('cheap-code.mjs'));
        return { status: 0, stdout: '', stderr: '' };
      }
    });
  }
});

test('no anomalies still advances the monitored log', async (t) => {
  const home = makeHome(t, { anomalies: [] });
  await runRemediation({ noWait: true, home });
  assert.match(fs.readFileSync(path.join(home, '.claude', 'logs', 'nightly-health-remediate.log'), 'utf8'), /remediation started/);
});


test('wrapper-held log uses stdout and a durable sibling without retrying its lock', async (t) => {
  const home = makeHome(t, { anomalies: [{ label: 'one' }, { label: 'two' }] });
  const logFile = path.join(home, '.claude', 'logs', 'nightly-health-remediate.log');
  const append = fs.appendFileSync;
  let lockedAttempts = 0;
  t.mock.method(fs, 'appendFileSync', (file, ...args) => {
    if (file === logFile) {
      lockedAttempts++;
      throw Object.assign(new Error('wrapper holds log'), { code: 'EBUSY' });
    }
    return append(file, ...args);
  });
  const { value: { value: result, lines }, lines: warnings } = await captureConsoleError(() => captureConsole(() => runRemediation({ noWait: true,
    home, playbooks: [], maxCodex: 0,
    notify: async () => assert.fail('no external notification'), decision: () => assert.fail('no decision')
  })));
  assert.equal(result.deferred.length, 0);
  assert.equal(result.budgetSkipped.length, 2);
  assert.equal(lockedAttempts, 1);
  assert.deepEqual(warnings, []);
  assert.equal(fs.readFileSync(logFile.replace(/\.log$/, '.events.log'), 'utf8'), lines.slice(0, 2).join('\n') + '\n');
  fs.writeFileSync(path.join(home, '.claude', '.nightly-health-last.json'), JSON.stringify({ anomalies: [] }));
  const healthy = await captureConsole(() => runRemediation({ noWait: true, home }));
  assert.match(healthy.lines[0], /remediation started/);
  assert.match(fs.readFileSync(logFile.replace(/\.log$/, '.events.log'), 'utf8'), /remediation started/);
});

function waitEvents(home) {
  const file = path.join(home, '.claude', 'logs', 'nightly-health-remediate.events.log');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').trim().split('\n')
    .filter(line => line.startsWith('{')).map(JSON.parse)
    .filter(row => row.event === 'remediate.wait_for_health');
}

test('wait_for_health reloads yesterday cache and processes today input after completion', async (t) => {
  const now = new Date('2026-11-06T00:20:00Z');
  const home = makeHome(t, { ranAt: '2026-11-05T00:27:00Z', anomalies: [{ label: 'stale' }] });
  const fresh = { ranAt: '2026-11-06T00:27:00Z', anomalies: [{ label: 'fresh' }] };
  let elapsed = 0, timer;
  const append = fs.appendFileSync;
  t.mock.method(fs, 'appendFileSync', (file, line, ...args) => {
    const result = append(file, line, ...args);
    if (String(file).endsWith('.events.log') && String(line).includes('"status":"start"')) {
      timer = setTimeout(() => fs.writeFileSync(path.join(home, '.claude', '.nightly-health-last.json'), JSON.stringify(fresh)), 5);
    }
    return result;
  });
  t.after(() => clearTimeout(timer));
  const result = await runRemediation({
    home, now, waitMin: 0.001, pollMs: 10, clock: () => now.getTime() + (elapsed += 10),
    playbooks: [], maxCodex: 0, run: () => assert.fail('no command expected'),
    notify: async () => assert.fail('no notification expected'), decision: () => assert.fail('no decision expected')
  });
  const events = waitEvents(home);
  assert.deepEqual(events.map(row => row.status), ['start', 'completed']);
  assert.equal(events[1].ranAtInput, fresh.ranAt);
  assert.deepEqual(result.budgetSkipped.map(row => row.label), ['fresh']);
});

test('wait_for_health marks stale input on timeout and continues remediation', async (t) => {
  const now = new Date('2026-11-06T00:20:00Z');
  const ranAt = '2026-11-05T00:27:00Z';
  const home = makeHome(t, { ranAt, anomalies: [{ label: 'stale' }] });
  let elapsed = 0;
  const result = await runRemediation({
    home, now, waitMin: 0.001, pollMs: 10, clock: () => now.getTime() + (elapsed += 10),
    playbooks: [], maxCodex: 0, run: () => assert.fail('no command expected'),
    notify: async () => assert.fail('no notification expected'), decision: () => assert.fail('no decision expected')
  });
  const events = waitEvents(home);
  assert.deepEqual(events.map(row => row.status), ['start', 'timeout']);
  assert.equal(events[1].stale_input, true);
  assert.equal(events[1].ranAtInput, ranAt);
  assert.deepEqual(result.budgetSkipped.map(row => row.label), ['stale']);
});

test('noWait bypasses wait_for_health events even with yesterday input', async (t) => {
  const now = new Date('2026-11-06T00:20:00Z');
  const home = makeHome(t, { ranAt: '2026-11-05T00:27:00Z', anomalies: [{ label: 'stale' }] });
  const result = await runRemediation({
    home, now, noWait: true, waitMin: 0.001, pollMs: 10, clock: () => now.getTime(),
    playbooks: [], maxCodex: 0, run: () => assert.fail('no command expected'),
    notify: async () => assert.fail('no notification expected'), decision: () => assert.fail('no decision expected')
  });
  assert.deepEqual(waitEvents(home), []);
  assert.deepEqual(result.budgetSkipped.map(row => row.label), ['stale']);
});

test('disk_hardware_error は git・codex・cheap-code を呼ばず decision が1回、翌日の件数違いは依頼済みで defer', async (t) => {
  const now = new Date('2026-09-10T12:00:00Z');
  const anomaly = { type: 'disk_hardware_error', label: 'ディスク故障の兆し', message: 'イベントID 153: 9件。影響の切り離し（R-1686）' };
  let decisions = 0, runs = 0;
  const run = () => { runs++; return { status: 0, stdout: '', stderr: '' }; };
  const home = makeHome(t, { anomalies: [anomaly] });
  const first = await runRemediation({ noWait: true, home, now, playbooks: [], run, decision: () => decisions++, notify: async () => {} });
  assert.equal(first.escalated.length, 1);
  assert.equal(decisions, 1);
  assert.equal(runs, 0);

  const next = new Date('2026-09-11T12:00:00Z');
  const again = { ...anomaly, message: 'イベントID 153: 10件。影響の切り離し（R-1686）' };
  assert.equal(anomalyFingerprint(again), anomalyFingerprint(anomaly));
  const secondHome = makeHome(t, { anomalies: [again] }, [{ fingerprint: anomalyFingerprint(anomaly), label: anomaly.label, outcome: 'escalated', ranAt: '2026-09-10T12:00:00Z' }]);
  const result = await runRemediation({ noWait: true, home: secondHome, now: next, playbooks: [], run, decision: () => decisions++, notify: async () => {} });
  assert.equal(result.deferred.length, 1);
  assert.match(result.deferred[0].reason, /切り離しの依頼済み/);
  assert.equal(decisions, 1);
  assert.equal(runs, 0);

  const dryHome = makeHome(t, { anomalies: [anomaly] });
  const dry = await runRemediation({ noWait: true, home: dryHome, now, dryRun: true, playbooks: [], run, decision: () => decisions++, notify: async () => {} });
  assert.equal(dry.plan[0].action, 'escalate');
  assert.match(dry.plan[0].reason, /R-1686/);
  assert.equal(runs, 0);
});
