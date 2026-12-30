import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSON_ALIASES, canonicalizeAliases, aliasPromptNote } from './lib/person-aliases.mjs';
import { runLlm } from './send-context-check.mjs';

// LLM判定の代わり。履歴＋送信予定の部分に「金功勇」と「田中太郎」が同居する（＝氏名がすり替わっている）ときだけNG。
const names = prompt => prompt.slice(prompt.indexOf('履歴:\n'));
const stub = captured => (_exe, args) => {
  const prompt = (captured.prompt = require_read(args[args.indexOf('--prompt-file') + 1]));
  const body = names(prompt);
  const swapped = body.includes('金功勇') && body.includes('田中太郎');
  return { status: 0, stdout: JSON.stringify({ verdict: swapped ? 'NG' : 'OK', reason: swapped ? '氏名の食い違い' : '整合', warnings: [] }), stderr: '' };
};
import fs from 'node:fs';
const require_read = f => fs.readFileSync(f, 'utf8');

test('別名表: 野村功勇・Kongyong Kim は金功勇と同一人物', () => {
  assert.deepEqual(PERSON_ALIASES[0].aliases.sort(), ['Kongyong Kim', '野村功勇']);
  assert.equal(canonicalizeAliases('署名は野村功勇、Kongyong Kim、kongyong kim 名義'), '署名は金功勇、金功勇、金功勇 名義');
  assert.match(aliasPromptNote(), /同一人物の別名/);
});

test('別名どうし（金功勇↔野村功勇）はLLMに渡す写しで同一化され、食い違いとして止まらない', () => {
  const cap = {};
  const v = runLlm([{ party: 'internal', text: '金功勇です。確認をお願いします' }], '署名は野村功勇名義です', { spawn: stub(cap) });
  assert.equal(v.ok, true);
  assert.equal(names(cap.prompt).includes('野村功勇'), false);
  assert.match(cap.prompt, /同一人物の別名/);
});

test('逆向き（履歴が野村功勇・本文が金功勇）も止まらない', () => {
  const cap = {};
  const v = runLlm([{ party: 'internal', text: '野村功勇名義で契約済みです' }], '金功勇より連絡します', { spawn: stub(cap) });
  assert.equal(v.ok, true);
});

test('本物の別人への取り違え（他人の氏名を金功勇に置き換える）は引き続き止まる', () => {
  const cap = {};
  const v = runLlm([{ party: 'internal', text: '金功勇です。確認をお願いします' }], '署名は田中太郎名義です', { spawn: stub(cap) });
  assert.equal(v.ok, false);
  assert.match(cap.prompt, /別人との取り違え）は従来どおり必ずNG/);
  assert.equal(names(cap.prompt).includes('田中太郎'), true);
});

test('照合モード（メール原本）でも別名は同一化、別人は残る', () => {
  const calls = [];
  const spawn = (_exe, args) => { calls.push(fs.readFileSync(args[args.indexOf('--prompt-file') + 1], 'utf8')); return { status: 0, stdout: '{"verdict":"OK","reason":"整合","warnings":[]}', stderr: '' }; };
  runLlm([], '野村功勇より報告。担当は田中太郎', { periodicReport: { recipient: '佐藤', sourceEvidence: '金功勇が連絡。担当は山田花子' }, spawn });
  const facts = calls[1];
  const section = facts.slice(facts.indexOf('メール原本:\n'));
  assert.equal(section.includes('野村功勇'), false);
  assert.ok(section.includes('田中太郎') && section.includes('山田花子'));
});
