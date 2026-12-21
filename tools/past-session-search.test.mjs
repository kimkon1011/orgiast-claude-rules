import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatResult, searchSessions } from './past-session-search.mjs';

const line = value => `${JSON.stringify(value)}\n`;
test('archiveだけの会話を発見し、検索範囲と除外を表示する', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'past-session-search-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const projects = path.join(home, '.claude', 'projects', 'p');
  const archive = path.join(home, '.claude', 'projects-archive', 'a');
  fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(archive, { recursive: true });
  fs.writeFileSync(path.join(projects, 'current.jsonl'), line({ type: 'user', sessionId: 'current', timestamp: '2026-12-21T00:00:00Z', message: { content: '別の話' } }));
  fs.writeFileSync(path.join(archive, '184b7fc0.jsonl'), line({ type: 'ai-title', sessionId: '184b7fc0', aiTitle: '超過分インセンティブ' }) + line({ type: 'user', sessionId: '184b7fc0', timestamp: '2026-10-29T06:00:00Z', message: { content: '超過分をインセンティブにする' } }));
  const result = await searchSessions({ terms: ['超過分', 'インセンティブ'], all: false, exclude: '', json: false }, { home });
  assert.equal(result.matches[0].sessionId, '184b7fc0'); assert.equal(result.matches[0].location, 'projects-archive');
  assert.match(formatResult(result), /projects: 1ファイル[\s\S]*projects-archive: 1ファイル[\s\S]*合計: 2ファイル/);
  const excluded = await searchSessions({ terms: ['別の話'], all: false, exclude: 'current', json: false }, { home });
  assert.match(formatResult(excluded), /除外（今の会話）: 1件/);
});

test('--allは別行に分散した語もファイル単位ANDで見つける', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'past-session-all-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'projects', 'p'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'split.jsonl'), line({ type: 'user', message: { content: '超過分の話' } }) + line({ type: 'assistant', message: { content: 'インセンティブ案' } }));
  const base = { terms: ['超過分', 'インセンティブ'], exclude: '', json: false };
  assert.equal((await searchSessions({ ...base, all: false }, { home })).matches.length, 0);
  assert.equal((await searchSessions({ ...base, all: true }, { home })).matches.length, 1);
});
