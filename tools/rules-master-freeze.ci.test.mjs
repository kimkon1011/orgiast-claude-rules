import test from 'node:test';
import assert from 'node:assert/strict';
import { main } from './rules-master-freeze.mjs';

test('PR の RULES-MASTER.md 凍結検査', { skip: !process.env.GITHUB_BASE_REF }, async () => {
  const messages = [];
  const output = message => messages.push(message);
  const code = await main(['--check'], { log: output, error: output });
  assert.equal(code, 0, messages.join('\n'));
});
