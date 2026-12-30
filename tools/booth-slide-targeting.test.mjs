// Tests for booth-slide-targeting.mjs (X-0201)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlidePrompt,
  buildBoothPrompt,
  showSample,
  showHelp,
  parseArgs,
  main,
} from './booth-slide-targeting.mjs';

// ---------- buildSlidePrompt ----------

test('buildSlidePrompt returns a prompt with persona and topic', () => {
  const prompt = buildSlidePrompt({
    persona: '健康志向の主婦',
    topic: 'おにぎりの作り方',
    hesitations: '市販品は塩分が気になる',
    showFirst: '減塩のコツ',
    slides: 6,
  });
  assert.ok(prompt.includes('健康志向の主婦'));
  assert.ok(prompt.includes('おにぎりの作り方'));
  assert.ok(prompt.includes('市販品は塩分が気になる'));
  assert.ok(prompt.includes('減塩のコツ'));
  assert.ok(prompt.includes('6枚'));
  assert.ok(prompt.includes('ArrowLeft'));
  assert.ok(prompt.includes('1ファイル完結'));
});

test('buildSlidePrompt with lang=en', () => {
  const prompt = buildSlidePrompt({
    persona: 'Busy Office Worker',
    topic: 'Onigiri Making',
    hesitations: 'No time to cook',
    showFirst: '5-minute recipes',
    slides: 5,
    lang: 'en',
  });
  assert.ok(prompt.includes('Busy Office Worker'));
  assert.ok(prompt.includes('Onigiri Making for Busy Office Worker'));
  assert.ok(prompt.includes('5枚')); // slides count still in Japanese format
});

test('buildSlidePrompt throws on missing args', () => {
  assert.throws(() => buildSlidePrompt({}), /required/);
  assert.throws(() => buildSlidePrompt({ persona: 'a' }), /required/);
  assert.throws(() => buildSlidePrompt({ persona: 'a', topic: 'b' }), /required/);
  assert.throws(() => buildSlidePrompt({ persona: 'a', topic: 'b', hesitations: 'c' }), /required/);
});

test('buildSlidePrompt default slides is 8', () => {
  const prompt = buildSlidePrompt({
    persona: '学生',
    topic: '節約レシピ',
    hesitations: '予算が限られている',
    showFirst: '材料費の内訳',
  });
  assert.ok(prompt.includes('8枚'));
});

// ---------- buildBoothPrompt ----------

test('buildBoothPrompt returns a prompt with industry and budget', () => {
  const prompt = buildBoothPrompt({
    industry: '製造業（工作機械）',
    budget: '80〜120万円',
    setupTime: '入場〜3日',
    hesitations: '他社と差別化できるか不安',
    showFirst: '同業種の実績写真、概算プラン比較',
    slides: 8,
  });
  assert.ok(prompt.includes('製造業（工作機械）'));
  assert.ok(prompt.includes('80〜120万円'));
  assert.ok(prompt.includes('入場〜3日'));
  assert.ok(prompt.includes('他社と差別化できるか不安'));
  assert.ok(prompt.includes('同業種の実績写真'));
  assert.ok(prompt.includes('ブース提案'));
  assert.ok(prompt.includes('予算帯ごとのプラン比較'));
});

test('buildBoothPrompt throws on missing args', () => {
  assert.throws(() => buildBoothPrompt({}), /required/);
  assert.throws(() => buildBoothPrompt({ industry: 'a' }), /required/);
  assert.throws(() => buildBoothPrompt({ industry: 'a', budget: 'b' }), /required/);
  assert.throws(() => buildBoothPrompt({ industry: 'a', budget: 'b', hesitations: 'c' }), /required/);
});

// ---------- showSample ----------

test('showSample returns sample personas', () => {
  const sample = showSample();
  assert.ok(sample.includes('忙しいサラリーマン'));
  assert.ok(sample.includes('節約したい学生'));
  assert.ok(sample.includes('健康志向の主婦'));
  assert.ok(sample.includes('食品製造（菓子メーカー）'));
});

// ---------- showHelp ----------

test('showHelp returns usage info', () => {
  const help = showHelp();
  assert.ok(help.includes('booth-slide-targeting.mjs'));
  assert.ok(help.includes('--persona'));
  assert.ok(help.includes('--booth'));
  assert.ok(help.includes('--sample'));
});

// ---------- parseArgs ----------

test('parseArgs parses study mode args', () => {
  const opts = parseArgs([
    '--persona', '学生',
    '--topic', '節約レシピ',
    '--hesitations', '予算が不安',
    '--show-first', '材料費',
    '--slides', '5',
  ]);
  assert.equal(opts.persona, '学生');
  assert.equal(opts.topic, '節約レシピ');
  assert.equal(opts.hesitations, '予算が不安');
  assert.equal(opts.showFirst, '材料費');
  assert.equal(opts.slides, 5);
  assert.equal(opts.booth, false);
});

test('parseArgs parses booth mode args', () => {
  const opts = parseArgs([
    '--booth',
    '--industry', '製造業',
    '--budget', '100万円',
    '--setup-time', '3日',
    '--hesitations', '差別化',
    '--show-first', '実績',
    '--lang', 'en',
  ]);
  assert.equal(opts.booth, true);
  assert.equal(opts.industry, '製造業');
  assert.equal(opts.budget, '100万円');
  assert.equal(opts.setupTime, '3日');
  assert.equal(opts.lang, 'en');
});

test('parseArgs sets defaults', () => {
  const opts = parseArgs(['--sample']);
  assert.equal(opts.slides, 8);
  assert.equal(opts.lang, 'ja');
  assert.equal(opts.sample, true);
  assert.equal(opts.booth, false);
});

test('parseArgs handles --help', () => {
  const opts = parseArgs(['--help']);
  assert.equal(opts.help, true);
});

// ---------- main (exit behavior) ----------

test('main with --help prints help and exits 0', () => {
  // Capture console.log, verify it contains help text
  const logs = [];
  const origLog = console.log;
  console.log = (msg) => logs.push(msg);
  try {
    main(['--help']);
    assert.ok(logs.some(l => l.includes('booth-slide-targeting.mjs')));
  } finally {
    console.log = origLog;
  }
});

test('main with --sample prints sample', () => {
  const logs = [];
  const origLog = console.log;
  console.log = (msg) => logs.push(msg);
  try {
    main(['--sample']);
    assert.ok(logs.some(l => l.includes('X-0201')));
    assert.ok(logs.some(l => l.includes('健康志向の主婦')));
  } finally {
    console.log = origLog;
  }
});

test('main with booth args prints booth prompt', () => {
  const logs = [];
  const origLog = console.log;
  console.log = (msg) => logs.push(msg);
  try {
    main(['--booth', '--industry', 'IT', '--budget', '50万', '--hesitations', 'デザイン', '--show-first', '実績']);
    assert.ok(logs.some(l => l.includes('IT')));
    assert.ok(logs.some(l => l.includes('50万')));
    assert.ok(logs.some(l => l.includes('ArrowLeft')));
  } finally {
    console.log = origLog;
  }
});

test('main with study args prints study prompt', () => {
  const logs = [];
  const origLog = console.log;
  console.log = (msg) => logs.push(msg);
  try {
    main(['--persona', '主婦', '--topic', '料理', '--hesitations', '時間', '--show-first', '時短']);
    assert.ok(logs.some(l => l.includes('主婦')));
    assert.ok(logs.some(l => l.includes('料理')));
  } finally {
    console.log = origLog;
  }
});
