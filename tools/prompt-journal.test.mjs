import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { dispatch } from './hook-dispatch.mjs';
import { journalDir, journalPrompt } from './prompt-journal.mjs';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-journal-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'cost-reporter.env'), 'REPORTER_LABEL=kim-PC\n');
  return home;
}

test('dispatch forwards the scheduled wake to urgent-blocker and journals only human prompts', async t => {
  const home = fixture(t);
  const session_id = randomUUID();
  const otherSession = randomUUID();
  const prompt = '次の確認に進む';
  const options = {
    home, overloaded: false,
    manifest: { events: { UserPromptSubmit: [{ name: 'urgent-blocker.mjs', node: true }] } },
    execute(_hook, raw) {
      return { status: 0, stdout: JSON.stringify(JSON.parse(raw).scheduledWake), stderr: '' };
    },
  };
  const submit = async (session_id, prompt) => {
    const result = await dispatch('UserPromptSubmit', JSON.stringify({ session_id, prompt }), options);
    return result.results[0].stdout;
  };

  assert.equal(await submit(session_id, prompt), 'false');
  await dispatch('PostToolUse', JSON.stringify({
    session_id, tool_name: 'ScheduleWakeup', tool_input: { prompt, delaySeconds: 0 },
  }), options);
  assert.equal(await submit(session_id, '先に確認してください'), 'false');
  assert.equal(await submit(otherSession, prompt), 'false');
  assert.equal(await submit(session_id, prompt), 'true');
  assert.equal(await submit(session_id, prompt), 'false');

  const dir = journalDir(home);
  const rows = fs.readdirSync(dir).sort().flatMap(file =>
    fs.readFileSync(path.join(dir, file), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line)));
  assert.deepEqual(rows.map(row => [row.session_id, row.prompt]), [
    [session_id, prompt],
    [session_id, '先に確認してください'],
    [otherSession, prompt],
    [session_id, prompt],
  ]);
});

test('journalPrompt skips scheduled and explicit loop wakes when called directly', t => {
  const home = fixture(t);
  const session_id = randomUUID();
  for (const input of [
    { prompt: '次の確認に進む', scheduledWake: true },
    { prompt: '<<autonomous-loop 起こし' },
    { prompt: '/loop 5m 確認' },
  ]) {
    assert.equal(journalPrompt({ session_id, ...input }, { home }), undefined);
  }
  assert.equal(fs.existsSync(journalDir(home)), false);
});
