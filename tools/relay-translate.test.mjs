import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildTranslationPrompt, chunkText, maskText, parseGlossary, relayTranslate, stripCodeFence, unmaskText,
} from './relay-translate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, 'relay-translate.mjs');

const GLOSSARY = [
  { ja: '株式会社オージャスト', zh: '奥贾斯特株式会社' },
  { ja: '展示会ブース', zh: '展会摊位' },
];

// 実APIを呼ばない偽の翻訳関数。翻訳呼び出しの記録も返す。
function fakeTranslator(map = {}) {
  const calls = [];
  const translate = async (text, { from, to }) => {
    calls.push({ text, from, to });
    return map[`${from}->${to}`] !== undefined ? map[`${from}->${to}`] : `[${to}]${text}`;
  };
  return { translate, calls };
}

test('maskText: URL・メール・日付・数値・用語を保護し unmask で完全復元する', () => {
  const source = '株式会社オージャストは2026年12月17日に https://orgiast.jp/event で展示会ブースを3件、費用120,000円で案内します。連絡先は info@orgiast.jp です。';
  const { masked, tokens } = maskText(source, GLOSSARY);
  assert.ok(!masked.includes('株式会社オージャスト'));
  assert.ok(!masked.includes('orgiast.jp'));
  assert.ok(!masked.includes('120,000'));
  assert.ok(masked.includes('⟦P0⟧'));
  assert.equal(unmaskText(masked, tokens), source);
  assert.equal(tokens.length, 7);
});

test('unmaskText: LLMが記号の間に空白を入れても復元する', () => {
  const { tokens } = maskText('株式会社オージャスト', GLOSSARY);
  assert.equal(unmaskText('⟦ P 0 ⟧のブース', tokens), '株式会社オージャストのブース');
});

test('unmaskText: 未知のトークンはそのまま残す', () => {
  assert.equal(unmaskText('⟦P9⟧ と ⟦P0⟧', ['A']), '⟦P9⟧ と A');
});

test('parseGlossary: 配列・terms形式・TSV文字列を受け付ける', () => {
  assert.deepEqual(parseGlossary([{ ja: 'ブース', zh: '摊位' }]), [{ ja: 'ブース', zh: '摊位' }]);
  assert.deepEqual(parseGlossary({ terms: [{ ja: 'ブース', zh: '摊位' }] }), [{ ja: 'ブース', zh: '摊位' }]);
  assert.deepEqual(parseGlossary('ブース\t摊位\n展示会 => 展会'), [
    { ja: 'ブース', zh: '摊位' }, { ja: '展示会', zh: '展会' },
  ]);
  assert.deepEqual(parseGlossary(''), []);
});

test('relayTranslate: ja→zh→ja の2回呼び出しとプレースホルダ復元', async () => {
  const source = '株式会社オージャストは2026年12月17日に展示会ブースを3件案内します。';
  const calls = [];
  const translate = async (text, { from, to }) => { calls.push({ text, from, to }); return text; };
  const result = await relayTranslate({ text: source, translate, via: 'zh', glossary: GLOSSARY });
  assert.deepEqual(calls.map((c) => `${c.from}->${c.to}`), ['ja->zh', 'zh->ja']);
  assert.equal(calls[0].text, result.masked);
  assert.notEqual(result.masked, source);
  assert.equal(result.text, source);
  assert.deepEqual(result.hops, [{ from: 'ja', to: 'zh' }, { from: 'zh', to: 'ja' }]);
});

test('relayTranslate: 多段 via は順番どおりに翻訳する', async () => {
  const { translate, calls } = fakeTranslator();
  const result = await relayTranslate({ text: '本文です。', translate, via: 'ru,hi', source: 'ja', target: 'ja' });
  assert.deepEqual(calls.map((c) => `${c.from}->${c.to}`), ['ja->ru', 'ru->hi', 'hi->ja']);
  assert.equal(result.text, '[ja][hi][ru]本文です。');
});

test('relayTranslate: via が target と同じなら翻訳せず原文を返す', async () => {
  const { translate, calls } = fakeTranslator();
  const result = await relayTranslate({ text: 'そのまま', translate, via: 'ja', source: 'ja', target: 'ja' });
  assert.equal(calls.length, 0);
  assert.equal(result.text, 'そのまま');
});

test('relayTranslate: 長文は maxChars で分割して各チャンクを翻訳する', async () => {
  const paragraph = 'あ'.repeat(120);
  const source = `${paragraph}\n\n${paragraph}`;
  const { translate, calls } = fakeTranslator();
  await relayTranslate({ text: source, translate, via: 'zh', maxChars: 150 });
  assert.ok(calls.length > 2, 'forward/back それぞれ分割される');
  assert.ok(calls.every((c) => c.text.length <= 150));
});

test('chunkText: 上限以下はそのまま、段落境界を保つ', () => {
  assert.deepEqual(chunkText('短い文', 100), ['短い文']);
  const chunks = chunkText('一つ目。\n\n二つ目。', 6);
  assert.equal(chunks.join(''), '一つ目。\n\n二つ目。');
  assert.ok(chunks.every((c) => c.length <= 6));
});

test('buildTranslationPrompt: 言語名とプレースホルダ保持の指示を含む', () => {
  const prompt = buildTranslationPrompt({ text: '⟦P0⟧の記事', from: 'ja', to: 'zh' });
  assert.match(prompt, /日本語のテキストを中国語に翻訳/);
  assert.match(prompt, /⟦P0⟧/);
  assert.match(prompt, /翻訳文だけを出力/);
});

test('stripCodeFence: コードフェンスを外す', () => {
  assert.equal(stripCodeFence('```text\n翻訳結果\n```'), '翻訳結果');
  assert.equal(stripCodeFence('  翻訳結果  '), '翻訳結果');
});

test('CLI --dry-run: APIを呼ばずマスク結果とプロンプトを表示する', () => {
  const result = spawnSync(process.execPath, [CLI, '--dry-run', '--glossary', JSON.stringify(GLOSSARY)], {
    input: '株式会社オージャストの展示会ブースを2026年12月17日に公開します。',
    encoding: 'utf8', timeout: 20000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /=== マスク済み原文 ===/);
  assert.match(result.stdout, /プロンプト 1 \(ja→zh\)/);
  assert.doesNotMatch(result.stdout, /株式会社オージャストの展示会ブースを2026/);
});

test('CLI --dry-run --json: 機械可読な出力を返す', () => {
  const result = spawnSync(process.execPath, [CLI, '--dry-run', '--json'], {
    input: '2026年12月17日の記事です。', encoding: 'utf8', timeout: 20000,
  });
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.masked, '⟦P0⟧の記事です。');
  assert.equal(parsed.tokens[0], '2026年12月17日');
  assert.equal(parsed.prompts[0].from, 'ja');
  assert.equal(parsed.prompts[0].to, 'zh');
});

test('CLI: 不明なオプションは exit 2', () => {
  const result = spawnSync(process.execPath, [CLI, '--unknown'], { input: 'x', encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /unknown option/);
});
