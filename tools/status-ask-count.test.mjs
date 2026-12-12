import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { classifyAsk } from './status-ask-count.mjs';

test('金さんの実発言8件を検出し1エピソードにする', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-count-'));
  const file = path.join(root, 'chat.txt');
  const phrases = ['インクは発注完了？', 'いんくなんですすめてないねん', '間に合うの？', 'なんで放置やねん', '9時とか先延ばしにするなよ', '9時ても大丈夫か検証したの？', 'ユーザーに事故を起こさせたいわけ？', 'で、どうするの？'];
  await fs.writeFile(file, phrases.map((text, index) => `2026-12-12 08:${String(27 + index).padStart(2, '0')} 金さん: ${text}`).join('\n'));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./status-ask-count.mjs', import.meta.url)), '--text', file, '--since', '2026-12-12T08:00:00+09:00', '--until', '2026-12-12T09:00:00+09:00', '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); const result = JSON.parse(run.stdout);
  assert.equal(result.asks, 8); assert.equal(result.episodes, 1);
});

test('作業依頼と名詞用法は誤検知しない', () => {
  for (const text of ['進捗シートを作って', 'どうなったら通知する仕組みを作って', 'PRを作って', 'どうなっているか調べてまとめて']) assert.equal(classifyAsk(text), null, text);
  assert.equal(classifyAsk('```\nどうなった？\n```'), null);
});

test('jsonl除外規則はsystem-reminder・指示ID・tool_result・isSidechainを除く', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ask-jsonl-'));
  const file = path.join(root, 'session.jsonl');
  const lines = [
    { type: 'user', timestamp: '2026-12-12T00:00:00Z', message: { content: '<system-reminder>まだ？' } },
    { type: 'user', timestamp: '2026-12-12T00:01:00Z', message: { content: '指示ID: 1 どうなった？' } },
    { type: 'user', timestamp: '2026-12-12T00:02:00Z', message: { content: [{ type: 'tool_result', content: 'まだ？' }] } },
    { type: 'user', timestamp: '2026-12-12T00:03:00Z', isSidechain: true, message: { content: '状況は？' } },
    { type: 'user', timestamp: '2026-12-12T00:04:00Z', message: { content: '終わった？' } },
  ];
  await fs.writeFile(file, lines.map(line => JSON.stringify(line)).join('\n'));
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./status-ask-count.mjs', import.meta.url)), '--transcripts', root, '--since', '2026-12-12T00:00:00Z', '--until', '2026-12-12T01:00:00Z', '--json'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr); const result = JSON.parse(run.stdout);
  assert.equal(result.messages, 1); assert.equal(result.asks, 1);
});

test('R7 長文指示・機械指示・疑問符なし完了語を除外し、本物だけ数える', () => {
  assert.equal(classifyAsk(`${'長い指示'.repeat(60)}どうなった？`), null);
  assert.equal(classifyAsk('あなたは014のClaude Codeです。どうなった？'), null);
  assert.equal(classifyAsk('作業が終わったので次へ'), null);
  assert.equal(classifyAsk('新通様に送る見積もりどうなってるんだっけ？'), 'status_ask');
  assert.equal(classifyAsk('終わった？'), 'status_ask');
});
