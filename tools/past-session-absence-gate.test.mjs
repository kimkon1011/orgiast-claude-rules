import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePastSessionAbsence } from './past-session-absence-gate.mjs';
const human = content => ({ type: 'user', message: { content } });
const use = (command) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'PowerShell', input: { command } }] } });
const raw = entries => entries.map(JSON.stringify).join('\n');
const question = '人事評価の超過分をインセンティブってプランはもう出ていたっけ？';
test('projectsだけのgrepで過去案を否定するとblock', () => {
  const result = evaluatePastSessionAbsence({ text: 'その案はまだ出ていません', humanText: question, transcriptRaw: raw([human(question), use('rg インセンティブ ~/.claude/projects')]) });
  assert.equal(result.decision, 'block'); assert.match(result.reason, /2026-12-21 実害/);
});
test('past-session-search実行済みならpass', () => {
  const result = evaluatePastSessionAbsence({ text: '見つかりませんでした', humanText: question, transcriptRaw: raw([human(question), use('node tools/past-session-search.mjs 超過分 インセンティブ')]) });
  assert.equal(result.decision, 'pass');
});
test('過去を尋ねていない会話はpass', () => {
  assert.equal(evaluatePastSessionAbsence({ text: '在庫はありません', humanText: '在庫はありますか？' }).decision, 'pass');
});
