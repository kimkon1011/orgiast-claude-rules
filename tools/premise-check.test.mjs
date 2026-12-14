import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildPrompt, checkPremise, formatThread, parseVerdict, premiseMode, runPremiseGate } from './lib/premise-check.mjs';

test('parseVerdict は囲い・前置きの最後の判定を読む', () => {
  assert.deepEqual(parseVerdict('前置き\n```json\n{"verdict":"STOP","reason":"古い","instead":"読む"}\n```'), { verdict: 'STOP', reason: '古い', instead: '読む' });
  assert.equal(parseVerdict('{"verdict":"PASS"}\n説明\n{"verdict":"STOP","reason":"後"}').verdict, 'STOP');
  assert.deepEqual(parseVerdict('```json\n{"verdict":"STOP","reason":"途中'), { verdict: 'UNKNOWN' });
});

test('checkPremise の合議表', async () => {
  const run = values => checkPremise({ action: '送る', messages: [], providers: ['a', 'b'], judge: async provider => {
    const value = values[provider]; if (value instanceof Error) throw value;
    return JSON.stringify({ verdict: value, reason: provider, instead: '読む' });
  }});
  assert.equal((await run({ a: 'STOP', b: 'STOP' })).decision, 'stop');
  const split = await run({ a: 'STOP', b: 'PASS' });
  assert.deepEqual({ decision: split.decision, warned: split.warned }, { decision: 'pass', warned: true });
  const failed = await run({ a: new Error(), b: new Error() });
  assert.deepEqual({ decision: failed.decision, unmeasured: failed.unmeasured }, { decision: 'pass', unmeasured: true });
  assert.equal((await run({ a: 'STOP', b: new Error() })).decision, 'warn');
});

test('buildPrompt は fixture と同じ見出し構成', () => {
  const prompt = buildPrompt({ action: '送信する', threadText: { title: '案件スレッド', text: '10:00 A: 本文' }, extraSources: [{ title: '報告元', text: '11:00 B: 変更' }] });
  assert.equal(prompt, '【実行しようとしている行動】\n送信する\n\n【最新の一次情報】\n案件スレッドの直近:\n10:00 A: 本文\n\n報告元の直近:\n11:00 B: 変更');
});

test('formatThread は時間窓・件数・添付を古い順で整形', () => {
  const messages = [
    { at: '2026-12-12T20:00:00Z', sender: '古い', text: '除外' },
    { at: '2026-12-14T10:00:00Z', sender: 'A', text: '一' },
    { at: '2026-12-14T10:01:00Z', sender: 'B', text: '', attachments: [{ caption: '伝票' }] },
    { at: '2026-12-14T10:02:00Z', sender: 'C', text: '三', attachments: [{ fileName: 'photo.jpg' }] },
  ];
  const text = formatThread(messages, { now: '2026-12-14T10:03:00Z', maxHours: 36, maxMessages: 2 });
  assert.doesNotMatch(text, /古い|A: 一/);
  assert.match(text, /19:01 B:  \[写真: 伝票\]/);
  assert.match(text, /19:02 C: 三 \[写真: photo.jpg\]/);
});

test('runPremiseGate は対象外・再照合・取得失敗を記録する', async () => {
  const rows = [], logger = (result, meta) => rows.push({ result, meta });
  let calls = 0;
  const judge = async () => { calls++; return '{"verdict":"STOP"}'; };
  assert.equal((await runPremiseGate({ action: '本文', chatID: 'ai', routesConfig: { aiChats: ['ai'] }, judge, logger })).skipped, true);
  assert.equal((await runPremiseGate({ action: '', chatID: 'x', judge, logger })).skipped, true);
  assert.equal((await runPremiseGate({ action: '本文', chatID: 'x', rechecked: 'スレッドを最後まで再読済み', judge, logger })).rechecked, true);
  const failed = await runPremiseGate({ action: '本文', chatID: 'x', retrievalFailed: true, judge, logger });
  assert.equal(failed.unmeasured, true); assert.equal(calls, 0); assert.equal(rows.length, 2);
});

test('premiseMode の既定は block', () => {
  assert.equal(premiseMode({}), 'block'); assert.equal(premiseMode({ PREMISE_GATE: 'warn' }), 'warn');
});

test('fixtures cases.json の全 id に txt がある', () => {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(.:)/, '$1')), '..', 'tests', 'fixtures', 'premise-check');
  const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
  for (const item of cases) assert.equal(fs.existsSync(path.join(dir, `${item.id}.txt`)), true, item.id);
});
