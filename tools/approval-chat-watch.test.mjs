import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { askCandidate, chatAwId, classifyAskHeuristic, classifyProgressHeuristic, deriveDeadline, resolutionHeuristic } from './lib/approval-chat-watch.mjs';
import { replay, main } from './approval-chat-watch.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'approval-chat-watch.json')));
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'approval-chat-watch', 'cases.json'))).messages;

test('候補、ID、必着からの期限逆算', () => {
  assert.equal(askCandidate(FIX[0].text), true);
  assert.match(chatAwId('c', 'm', 0), /^AW-CHAT-[0-9a-f]{8}$/);
  assert.equal(deriveDeadline(FIX[0].text, FIX[0].ts, CONFIG).deadlineAt, '2026-12-15T12:00:00+09:00');
});

test('承認待ち・進捗質問・解決を区別する', () => {
  const ask = classifyAskHeuristic(FIX[0], CONFIG);
  assert.equal(ask.isAsk, true);
  assert.equal(classifyAskHeuristic(FIX[3], CONFIG).isAsk, false);
  assert.equal(classifyProgressHeuristic(FIX[1]).isProgressQuestion, true);
  assert.equal(resolutionHeuristic(ask.items[0], { text: 'この文面で別のお客様へ送信する' }), false);
  assert.equal(resolutionHeuristic(ask.items[0], FIX[2]), true);
});

test('replay は共有先へ触らず、登録漏れ・前倒し投稿・事故候補・解決を記録する', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-chat-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const corpus = path.join(dir, 'corpus.json');
  fs.writeFileSync(corpus, JSON.stringify({ messages: FIX }));
  const result = await replay({ corpus, from: '2026-12-14T16:25:00+09:00', to: '2026-12-15T08:00:00+09:00', step: 5, out: dir, config: CONFIG });
  const item = result.items[0];
  assert.equal(item.deadlineAt, '2026-12-15T12:00:00+09:00');
  assert.equal(item.registration, 'missing');
  assert.equal(item.status, 'resolved');
  assert.equal(result.state.incidents.length, 1);
  assert.ok(result.events.some(x => x.type === 'chat-post' && x.at.startsWith('2026-12-14T13:'))); // 22時台 JST
  assert.ok(fs.existsSync(path.join(dir, 'summary.md')));
});

test('resolve は --by 無しを拒否する', async () => {
  assert.equal(await main(['resolve', 'AW-CHAT-deadbeef'], { env: { APPROVAL_CHAT_WATCH_REPORTS: os.tmpdir() } }), 1);
});

test('CLI eval は匿名 fixture 以外をリポジトリに要求しない', () => {
  const cli = path.join(ROOT, 'tools', 'approval-chat-watch.mjs');
  const child = spawnSync(process.execPath, [cli, 'status', '--reports', fs.mkdtempSync(path.join(os.tmpdir(), 'approval-status-'))], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /未決: 0件/);
});
