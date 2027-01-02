import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dispatch } from './hook-dispatch.mjs';
import { collapseHooks, defaultRepo, repositoryHooks } from './hook-dispatch-registry.mjs';
import { watchPollEnv } from './register-hooks.mjs';

const config = JSON.parse(fs.readFileSync(new URL('../config/claude-watch-poll.json', import.meta.url), 'utf8'));
const polling = { CHOKIDAR_USEPOLLING: '1', CHOKIDAR_INTERVAL: '10000' };

test('000 receives both settings once and keeps unrelated keys', () => {
  assert.deepEqual(watchPollEnv('000', config), polling);
  const env = Object.freeze({ OTHER: 'keep' });
  const next = watchPollEnv('000', config, env);
  assert.deepEqual(next, { ...env, ...polling });
  assert.equal(watchPollEnv('000', config, next), next);
});

test('the number resolved for the 000 hostname is a target', async () => {
  const { resolvePcNumber } = await import('./lib/pc-number.mjs');
  assert.deepEqual(watchPollEnv(resolvePcNumber({ env: {}, hostname: '000KimPC' }), config), polling);
});

test('either existing key preserves the entire environment', () => {
  for (const env of [{ CHOKIDAR_USEPOLLING: '' }, { CHOKIDAR_INTERVAL: '50' }]) {
    assert.equal(watchPollEnv('000', config, Object.freeze(env)), env);
  }
});

test('other PCs, unknown PCs and missing or broken configuration are unchanged', () => {
  for (const pc of ['001', '', undefined]) assert.equal(watchPollEnv(pc, config), undefined);
  for (const bad of [undefined, {}, { pcs: '000', env: polling }, { pcs: ['000'], env: {} }]) {
    assert.equal(watchPollEnv('000', bad), undefined);
  }
});

test('SessionStart unsets only the distributed pair once and preserves hook output', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-poll-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'bash.env');
  const script = fileURLToPath(new URL('./claude-watch-env.mjs', import.meta.url));
  function run(overrides = {}, event = 'SessionStart') {
    const env = { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home,
      CLAUDE_ENV_FILE: file, ...polling, ...overrides };
    const input = JSON.stringify({ hook_event_name: event, session_id: 'test' });
    assert.equal(execFileSync(process.execPath, [script], { env, input, encoding: 'utf8' }), '');
  }
  run({ CHOKIDAR_INTERVAL: '500' });
  run({ CHOKIDAR_USEPOLLING: '0' });
  run({}, 'UserPromptSubmit');
  assert.equal(fs.existsSync(file), false);
  fs.writeFileSync(file, 'export OTHER=keep');
  run();
  run();
  assert.equal(fs.readFileSync(file, 'utf8'), 'export OTHER=keep\nunset CHOKIDAR_USEPOLLING CHOKIDAR_INTERVAL\n');
  run({ CLAUDE_ENV_FILE: home });
});

test('SessionStart dispatch runs the registered watch hook even when overloaded', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-dispatch-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = path.join(home, 'bash.env');
  const { manifest } = collapseHooks(repositoryHooks(defaultRepo, home), defaultRepo, home);
  const hooks = manifest.events.SessionStart.filter(h => h.name === 'claude-watch-env.mjs');
  assert.equal(hooks.length, 1);
  assert.equal(hooks[0].critical, true);

  const result = await dispatch('SessionStart', JSON.stringify({ hook_event_name: 'SessionStart' }), {
    home, overloaded: true, manifest: { events: { SessionStart: hooks } },
    env: { ...process.env, HOME: home, USERPROFILE: home, ORGIAST_HOME: home,
      CLAUDE_ENV_FILE: file, ...polling },
  });
  assert.equal(result.results[0].criticalUnfinished, undefined);
  assert.equal(fs.readFileSync(file, 'utf8'), 'unset CHOKIDAR_USEPOLLING CHOKIDAR_INTERVAL\n');
});
