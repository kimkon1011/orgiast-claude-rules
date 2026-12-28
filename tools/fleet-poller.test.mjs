import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

test('指示取得に失敗したら記録を保ち、復旧時に一度だけ受け付ける', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'poll-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '.fleet-report-guard'), '');
  const file = path.join(dir, '.fleet-processed');
  fs.writeFileSync(file, 'old\n');
  const poll = status => spawnSync(process.execPath, ['--input-type=module', '-e', `
    globalThis.fetch = async () => Response.json({ runId: 'new', task: 'cost-report' }, { status: ${status} });
    await import('./tools/fleet-poller.mjs');
  `], { encoding: 'utf8', env: { ...process.env, ORGIAST_HOME: home, ORGIAST_REPO: home,
    ORGIAST_FLEET_COMMAND_URL: '', GH_TOKEN: 'fixture' } });
  fs.mkdirSync(path.join(home, 'tools'));
  const marker = path.join(home, 'executed');
  fs.writeFileSync(path.join(home, 'tools', 'claude-cost-reporter.mjs'),
    "import fs from 'node:fs'; fs.appendFileSync(process.env.ORGIAST_HOME + '/executed', '1');");
  const failure = poll(503);
  assert.equal(failure.status, 0, failure.stderr);
  assert.match(failure.stderr, /command poll failed/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old\n');
  assert.ok(!fs.existsSync(marker));
  for (let i = 0; i < 2; i++) assert.equal(poll(200).status, 0);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old\nnew\n');
  assert.equal(fs.readFileSync(marker, 'utf8'), '1');
});
