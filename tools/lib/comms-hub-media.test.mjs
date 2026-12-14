import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { askImageOcr } from './comms-hub-media.mjs';

test('OCR extraction reaches OpenRouter with image after Gemini fails', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'media-routing-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'gemini.env'), 'GEMINI_API_KEY=fixture');
  fs.writeFileSync(path.join(home, '.claude', 'openrouter.env'), 'OPENROUTER_API_KEY=fixture');
  const requests = [];
  const result = await askImageOcr({ home, buffer: Buffer.from('fixture'), mime: 'image/png', fetchImpl: async (url, init) => {
    requests.push(new URL(url).hostname);
    const payload = JSON.parse(init.body);
    assert.equal(payload.messages.at(-1).content[1].image_url.url, 'data:image/png;base64,Zml4dHVyZQ==');
    if (String(url).includes('googleapis')) return new Response('unavailable', { status: 400 });
    assert.match(payload.model, /gemini/);
    return new Response(JSON.stringify({ choices: [{ message: { content: '文字: ABC123\n説明: 型番' } }], usage: {} }));
  } });
  assert.deepEqual(requests, ['generativelanguage.googleapis.com', 'openrouter.ai']);
  assert.equal(result.letter, 'ABC123'); assert.equal(result.provider, 'openrouter');
  const rows = fs.readFileSync(path.join(home, '.claude', 'executor-usage.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(rows.every(row => row.category === 'extraction'));
});
