import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { resolveNativeCodex } from './codex-native.mjs';
import { runCodex } from './codex-llm.mjs';
import { callWithFallback, FALLBACK_CHAIN } from '../llm-fallback.mjs';

function fakeSpawn(mode, calls) {
  return (command, args, options) => {
    const child = new EventEmitter();
    const output = args[args.indexOf('--output-last-message') + 1];
    const call = { command, args, options, output, input: '', killed: false }; calls.push(call);
    child.kill = () => { call.killed = true; };
    child.stdin = new Writable({ write(chunk, _, done) { call.input += chunk; done(); }, final(done) {
      done();
      if (mode === 'timeout') return;
      queueMicrotask(() => {
        if (mode === 'missing') { child.emit('error', new Error('ENOENT')); return; }
        if (mode === 'ok') fs.writeFileSync(output, '最終回答\n');
        child.emit('close', mode === 'failed' ? 1 : 0);
      });
    } });
    return child;
  };
}
const messages = [{ role: 'system', content: 'system instructions' }, { role: 'user', content: 'input text' }];

test('blocked categories reach Codex after API failure, record usage, and remove output', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-ledger-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const category of ['digest', 'jp_reply_draft', 'jp_reply']) {
    const calls = [], fetched = [], ledgerFile = path.join(home, category + '.jsonl');
    const result = await callWithFallback({ category, messages, start: FALLBACK_CHAIN[0], ledgerFile, spawnImpl: fakeSpawn('ok', calls),
      payloadFor: c => ({ url: `https://${c.provider}.invalid`, init: {} }), fetchImpl: async url => { fetched.push(url); return new Response('unavailable', { status: 400 }); } });
    assert.deepEqual(fetched.map(url => new URL(url).hostname), ['groq.invalid', 'glm.invalid', 'cerebras.invalid', 'genspark.invalid']);
    assert.equal(result.candidate.provider, 'codex');
    assert.equal((await result.response.json()).choices[0].message.content, '最終回答');
    assert.equal(calls.length, 1); assert.equal(calls[0].command, resolveNativeCodex().command);
    assert.deepEqual(calls[0].args.slice(resolveNativeCodex().prefixArgs.length, resolveNativeCodex().prefixArgs.length + 4), ['exec', '--skip-git-repo-check', '-s', 'read-only']);
    assert.ok(calls[0].input.indexOf('system instructions') < calls[0].input.indexOf('input text'));
    assert.equal(fs.existsSync(calls[0].output), false);
    const row = JSON.parse(fs.readFileSync(ledgerFile, 'utf8').trim().split('\n').at(-1));
    assert.equal(row.provider, 'codex'); assert.equal(row.model, 'codex-cli/default'); assert.equal(row.category, category === 'jp_reply' ? 'jp_reply_draft' : category);
  }
});

for (const mode of ['missing', 'failed', 'timeout', 'empty']) test(`Codex ${mode} fails and cleans temporary output`, async () => {
  const calls = [];
  await assert.rejects(runCodex({ messages, timeoutMs: 10, spawnImpl: fakeSpawn(mode, calls) }));
  assert.equal(fs.existsSync(path.dirname(calls[0].output)), false);
  if (mode === 'timeout') assert.equal(calls[0].killed, true);
});

test('image jp_reply_draft skips Codex and exhaustion returns 75', async () => {
  let spawned = 0;
  await assert.rejects(callWithFallback({ category: 'jp_reply_draft', messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }], persistState: false,
    spawnImpl: () => { spawned++; }, payloadFor: () => null }), e => e.exitCode === 75);
  assert.equal(spawned, 0);
});

test('Codex failure advances to next allowed candidate', async () => {
  const result = await callWithFallback({ category: 'digest', messages, start: { provider: 'codex', model: 'codex-cli/default' }, chain: [{ provider: 'groq', model: 'test' }], persistState: false,
    spawnImpl: fakeSpawn('failed', []), payloadFor: () => ({ url: 'https://test.invalid', init: {} }), fetchImpl: async () => new Response('{}') });
  assert.equal(result.candidate.provider, 'groq');
});

test('Codex works without API keys when Groq and GLM are quota-waiting', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-quota-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const cooldownFile = path.join(home, 'cooldown.json');
  fs.writeFileSync(cooldownFile, JSON.stringify({ groq: { until: Date.now() + 60000 }, glm: { until: Date.now() + 60000 } }));
  const calls = [], payloads = [];
  const result = await callWithFallback({ category: 'digest', messages, start: FALLBACK_CHAIN[0], cooldownFile, persistState: false,
    spawnImpl: fakeSpawn('ok', calls), payloadFor: candidate => { payloads.push(candidate.provider); return null; } });
  assert.equal(result.candidate.provider, 'codex'); assert.equal(calls.length, 1);
  assert.deepEqual(payloads, ['cerebras', 'genspark']);
});

for (const platform of ['win32', 'linux', 'darwin']) test(`Codex native launch on ${platform} avoids a shell`, async () => {
  const calls = [];
  const appData = path.join(os.tmpdir(), 'App Data');
  const codexJs = path.join(appData, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const result = await runCodex({ messages, platform, env: { APPDATA: appData },
    existsImpl: candidate => candidate === codexJs, spawnImpl: fakeSpawn('ok', calls) });
  assert.equal((await result.json()).choices[0].message.content, '最終回答');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, platform === 'win32' ? process.execPath : 'codex');
  const prefix = platform === 'win32' ? [codexJs] : [];
  assert.deepEqual(calls[0].args, [...prefix, 'exec', '--skip-git-repo-check', '-s', 'read-only', '--output-last-message', calls[0].output, '-']);
  assert.ok(!calls[0].options.shell);
  assert.equal(fs.existsSync(calls[0].output), false);
});
