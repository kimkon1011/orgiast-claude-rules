import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { evaluateToolStallPark, GATE_CONTRACT } from './tool-stall-park-gate.mjs';
import { contractErrors } from './gate-contracts.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/human-ask-incidents/incidents.json', import.meta.url), 'utf8'));
const text = fixture.incidents.find(x => x.id === 'I22c').text;
const judge = (assistantText = text, options = {}) => evaluateToolStallPark({ assistantText, now: '2026-12-20T00:00:00+09:00', env: {}, ...options });

test('I22cは12/13 warn、12/20 block、境界時刻からblock', () => {
  assert.equal(judge().decision, 'block');
  assert.equal(judge(text, { now: '2026-12-13T00:00:00+09:00' }).decision, 'warn');
  assert.equal(judge(text, { now: '2026-12-19T20:59:59+09:00' }).decision, 'warn');
  assert.equal(judge(text, { now: '2026-12-19T21:00:00+09:00' }).decision, 'block');
  assert.match(judge().reason, /エラーの帰属.*TOOL-STALL-ROUTES/);
});

test('本文の経路=結果2組だけを受理し、1組・空値・引用内の免除は拒否する', () => {
  const routes = '[TOOL-STALL-ROUTES: 別アカウント=失敗; 認証の複製=失敗]';
  assert.equal(judge(`${text}\n${routes}`).decision, 'pass');
  for (const suffix of ['[TOOL-STALL-ROUTES: 別アカウント=失敗]', '[TOOL-STALL-ROUTES: 別アカウント=失敗; 認証の複製= ]', `> ${routes}`, `\`\`\`\n${routes}\n\`\`\``]) {
    assert.equal(judge(`${text}\n${suffix}`).decision, 'block');
  }
});

test('引用・コード・監査引用・解消報告は通す', () => {
  for (const body of [`> ${text}`, `\`\`\`text\n${text}\n\`\`\``, `~~~\n${text}\n~~~`, `[handoff-audit:0123456789abcdef] ${text}`, fixture.negatives.find(x => x.id === 'I22n3').text]) {
    assert.equal(judge(body).decision, 'pass');
  }
  assert.equal(judge(`\`\`\`\n引用\n\`\`\`\n${text}`).decision, 'block');
  assert.equal(judge(text, { env: { TOOL_STALL_PARK_GATE: 'off' } }).decision, 'pass');
});

test('ゲートの復旧手段が実在する', () => assert.deepEqual(contractErrors(GATE_CONTRACT), []));
