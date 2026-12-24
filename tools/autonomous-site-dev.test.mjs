import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { auditHtml, scorePage, collectHtmlFiles, requestSuggestions, renderMarkdown, main } from './autonomous-site-dev.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const makeSite = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'x0059-'));
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(root, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
};
const goodHtml = '<!doctype html><html lang="ja"><head><meta name="viewport" content="width=device-width"><title>十分な長さを持つ良いページタイトルです</title><meta name="description" content="これは検索結果に表示するための十分な長さを備えた説明文であり、ページの内容を具体的かつ明確に伝える文章です。"><meta property="og:title" content="title"><meta property="og:image" content="image.jpg"></head><body><h1>見出し</h1><img src="x" alt="説明"><a href="/contact">お問い合わせ</a></body></html>';
const finding = { page: 'index.html', rule: 'html-lang', severity: 'high', message: 'missing' };

test('good page has no findings and score 100', () => {
  const findings = auditHtml(goodHtml, 'index.html');
  assert.deepEqual(findings, []);
  assert.equal(scorePage(findings), 100);
});
test('bad page reports every missing rule', () => {
  const rules = new Set(auditHtml('<html><head></head><body><img src="x"></body></html>', 'bad.html').map((x) => x.rule));
  for (const rule of ['html-lang','viewport-meta','title-missing','description-missing','h1-count','img-alt','og-title','og-image','cta-missing']) assert(rules.has(rule), rule);
});
test('two h1 elements are reported', () => {
  assert.match(auditHtml('<h1>A</h1><h1>B</h1>', 'two.html').find((x) => x.rule === 'h1-count').message, /count is 2/);
});
test('collectHtmlFiles excludes node_modules and .git', (t) => {
  const root = makeSite({ 'index.html': '', 'sub/a.html': '', 'node_modules/x.html': '', '.git/y.html': '' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(collectHtmlFiles(root).map((x) => path.relative(root, x).replaceAll('\\', '/')), ['index.html', 'sub/a.html']);
});
test('requestSuggestions falls through in provider order', async () => {
  const calls = [];
  const result = await requestSuggestions([finding], { provider: 'gemini', runner: async (args) => {
    const provider = args[args.indexOf('--provider') + 1]; calls.push(provider);
    return provider === 'groq' ? { code: 0, stdout: 'done' } : { code: 1, stdout: '' };
  } });
  assert.deepEqual(calls, ['gemini', 'groq']);
  assert.deepEqual(result, { provider: 'groq', content: 'done' });
});
test('requestSuggestions returns null when all fail', async () => {
  assert.equal(await requestSuggestions([finding], { provider: 'deepseek', runner: async () => { throw new Error('fail'); } }), null);
});
test('disallowed providers reject and main returns 2', async () => {
  for (const provider of ['anthropic', 'claude', 'foo']) {
    await assert.rejects(requestSuggestions([finding], { provider }), /Unsupported provider/);
    assert.equal(await main(['--site', '.', '--provider', provider]), 2);
  }
});
test('kimi and openrouter are accepted', async () => {
  for (const provider of ['kimi', 'openrouter']) {
    const calls = [];
    const result = await requestSuggestions([finding], { provider, runner: async (args) => {
      calls.push(args[args.indexOf('--provider') + 1]); return { code: 0, stdout: 'ok' };
    } });
    assert.equal(result.provider, provider);
    assert.deepEqual(calls, [provider]);
  }
});
test('main JSON parses and nests findings', async (t) => {
  const root = makeSite({ 'index.html': goodHtml });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const output = []; const original = console.log; console.log = (x) => output.push(x);
  try { assert.equal(await main(['--site', root, '--json']), 0); } finally { console.log = original; }
  const parsed = JSON.parse(output.join(''));
  assert(Array.isArray(parsed.pages[0].findings));
  assert(!Object.hasOwn(parsed, 'findings'));
});
test('main returns 2 for missing site, absent path, unknown option, and missing values', async () => {
  assert.equal(await main([]), 2);
  assert.equal(await main(['--site', path.join(os.tmpdir(), 'x0059-no-such-path')]), 2);
  assert.equal(await main(['--wat']), 2);
  assert.equal(await main(['--site']), 2);
  assert.equal(await main(['--site', '.', '--provider']), 2);
  assert.equal(await main(['--site', '.', '--out']), 2);
});
test('source omits forbidden company and model tokens', () => {
  const source = fs.readFileSync(path.join(here, 'autonomous-site-dev.mjs'), 'utf8');
  assert(!/anthropic/i.test(source));
  assert(!/claude-/i.test(source));
});
test('renderMarkdown includes required sections and failed suggestion text', () => {
  const markdown = renderMarkdown({ score: 85.5, pages: [{ page: 'index.html', score: 85, findings: [finding] }], suggestions: null });
  assert.match(markdown, /Overall Score: 85\.5/);
  assert.match(markdown, /\| index\.html \| 85 \|/);
  assert.match(markdown, /missing \(high\)/);
  assert.match(markdown, /LLM提案: 全プロバイダ失敗/);
});
test('CLI emits parseable JSON and rejects an unlisted provider with exit 2', (t) => {
  const root = makeSite({ 'index.html': goodHtml });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(here, 'autonomous-site-dev.mjs');
  const valid = spawnSync(process.execPath, [script, '--site', root, '--json'], { encoding: 'utf8' });
  assert.equal(valid.status, 0);
  const parsed = JSON.parse(valid.stdout);
  assert.equal(parsed.pages.length, 1);
  const invalid = spawnSync(process.execPath, [script, '--site', root, '--provider', 'foo'], { encoding: 'utf8' });
  assert.equal(invalid.status, 2);
});
