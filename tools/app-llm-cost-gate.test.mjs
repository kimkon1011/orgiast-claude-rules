import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanDiffForClaudeApi } from './app-llm-cost-gate.mjs';

const hook = path.resolve('tools/app-llm-cost-gate.mjs');
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'app-cost-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, '.github/workflows'), { recursive: true });
  fs.mkdirSync(path.join(cwd, 'scripts'));
  fs.writeFileSync(path.join(cwd, '.github/workflows/batch.yml'), 'ANTHROPIC_API_KEY');
  fs.writeFileSync(path.join(cwd, 'scripts/batch.ts'), 'GEMINI_API_KEY');
  const transcript_path = path.join(cwd, 'transcript.jsonl');
  const say = text => fs.writeFileSync(transcript_path, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }) + '\n');
  say('Starting batch');
  const run = (tool_name, tool_input, env = {}) => {
    const result = spawnSync(process.execPath, [hook], { cwd, input: JSON.stringify({ tool_name, tool_input, cwd, transcript_path }), encoding: 'utf8', env: { ...process.env, APP_LLM_COST_GATE: '', ...env } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout ? JSON.parse(result.stdout).hookSpecificOutput.permissionDecision : undefined;
  };
  return { cwd, say, run };
}
const edit = { file_path: 'app.ts', new_string: 'new Anthropic(', old_string: '' };
for (const marker of ['@anthropic-ai/sdk', 'new Anthropic(', 'api.anthropic.com', 'anthropic.messages.create', 'web_search_20']) {
  test(`new provider marker blocked: ${marker}`, t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: marker }), 'deny'));
}
test('Twilio client.messages.create is not treated as Anthropic', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'client.messages.create({ to, body })' }), undefined));
// Plan-status endpoints under /api/oauth/ consume no tokens and are not billed, so they are outside §2.8.0.
for (const url of ['https://api.anthropic.com/api/oauth/usage', "fetch('https://api.anthropic.com/api/oauth/profile')"]) {
  test(`oauth status endpoint passes: ${url}`, t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: url }), undefined));
}
test('inference endpoint on the same host is still blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'https://api.anthropic.com/v1/messages' }), 'deny'));
test('mixing an oauth status URL with an inference URL is blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'const a = "https://api.anthropic.com/api/oauth/usage";\nconst b = "https://api.anthropic.com/v1/messages";' }), 'deny'));
test('reason naming 3 other AIs passes', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: '// LLM-PROVIDER-REASON: Gemini 一致1/3, Perplexity 一致2/5, Grok 一致1/5 で品質不足\nnew Anthropic(' }), undefined));
test('reason naming only 1 other AI is blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: '// LLM-PROVIDER-REASON: Gemini で品質不足\nnew Anthropic(' }), 'deny'));
test('reason without other AI names is blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: '// LLM-PROVIDER-REASON: required feature\nnew Anthropic(' }), 'deny'));
test('same AI repeated does not count as 3', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: '// LLM-PROVIDER-REASON: Gemini Flash, Gemini Pro, gemini 2段\nnew Anthropic(' }), 'deny'));
test('reason in existing file passes', t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, 'app.ts'), '// LLM-PROVIDER-REASON: Gemini 一致1/3, Perplexity 一致2/5, Grok 一致1/5 で品質不足'); assert.equal(f.run('Edit', edit), undefined); });
for (const file_path of ['orgiast-claude-rules/tools/a.mjs', '.claude/a.js', 'app.test.ts', 'README.md']) {
  test(`excluded ${file_path}`, t => assert.equal(fixture(t).run('Edit', { ...edit, file_path }), undefined));
}
test('existing marker passes', t => assert.equal(fixture(t).run('Edit', { ...edit, old_string: 'new Anthropic(' }), undefined));
test('anthropic ternary fallback is blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'const provider = failed ? "anthropic" : "gemini"' }), 'deny'));
test('claude model nullish default is blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'const model = configured ?? "claude-haiku-5-5"' }), 'deny'));
test('new literal passes with reason naming 3 other AIs', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: '// LLM-PROVIDER-REASON: Kimi 失敗, DeepSeek 失敗, Groq 失敗\nreturn "anthropic"' }), undefined));
test('existing claude model literal passes', t => assert.equal(fixture(t).run('Edit', { ...edit, old_string: 'model ?? "claude-sonnet-5"', new_string: 'fallback ?? "claude-sonnet-5"' }), undefined));
test('existing anthropic literal is blocked when moved into a default return', t => assert.equal(fixture(t).run('Edit', { ...edit, old_string: 'providers.push("anthropic")', new_string: 'return "anthropic"' }), 'deny'));
test('claude model literal in markdown passes', t => assert.equal(fixture(t).run('Edit', { ...edit, file_path: 'providers.md', new_string: 'default: "claude-opus-5"' }), undefined));
test('anthropic default in test file passes', t => assert.equal(fixture(t).run('Edit', { ...edit, file_path: 'provider.test.ts', new_string: 'return "anthropic"' }), undefined));
test('Claude model type union passes', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'type Model = "gemini" | "claude-sonnet-5"' }), undefined));
test('Anthropic case label passes', t => assert.equal(fixture(t).run('Edit', { ...edit, new_string: 'case "anthropic": return handleAnthropic()' }), undefined));
test('different newly added marker blocked', t => assert.equal(fixture(t).run('Edit', { ...edit, old_string: '@anthropic-ai/sdk' }), 'deny'));
test('Write and MultiEdit checked', t => { const f = fixture(t); assert.equal(f.run('Write', { file_path: 'app.ts', content: edit.new_string }), 'deny'); assert.equal(f.run('MultiEdit', { file_path: 'app.ts', edits: [{ old_string: '', new_string: edit.new_string }] }), 'deny'); });
test('workflow limit 1000 blocked', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run batch.yml -f limit=1000' }), 'deny'));
test('PowerShell tool checks large counts', t => assert.equal(fixture(t).run('PowerShell', { command: 'node scripts/batch.ts --count=1000' }), 'deny'));
test('valid measured estimate passes', t => { const f = fixture(t); f.say('[COST-ESTIMATE: 1件 $0.01(3件実測)×1000件=$10 / 上限$20]'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f limit=1000' }), undefined); });
for (const [label, text] of [
  ['over budget', '1件 $1(3件実測)×1000件=$1000 / 上限$20'],
  ['wrong count', '1件 $1(3件実測)×100件=$100 / 上限$200'],
  ['wrong arithmetic', '1件 $1(3件実測)×1000件=$10 / 上限$20'],
  ['sample too large', '1件 $0.01(11件実測)×1000件=$10 / 上限$20'],
]) test(label, t => { const f = fixture(t); f.say(`[COST-ESTIMATE: ${text}]`); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f count=1000' }), 'deny'); });
test('small batch passes', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run batch.yml -f limit=5' }), undefined));
test('workflow without paid key passes', t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, '.github/workflows/batch.yml'), 'echo hello'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f limit=1000' }), undefined); });
for (const command of ['npx tsx scripts/batch.ts 1000', 'node scripts/batch.ts --mode collect 1000', 'gh workflow run batch.yml --field=count=1000']) test(command, t => assert.equal(fixture(t).run('Bash', { command }), 'deny'));
test('OPENROUTER key is treated as paid', t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, '.github/workflows/batch.yml'), 'OPENROUTER_API_KEY'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f count=1000' }), 'deny'); });
for (const key of ['GOOGLE_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'AZURE_OPENAI_API_KEY']) {
  test(`${key} is treated as paid`, t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, '.github/workflows/batch.yml'), key); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f count=1000' }), 'deny'); });
}
test('missing workflow and real batch compound command is denied', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run absent.yml -f count=1000; node scripts/batch.ts 1000' }), 'deny'));
test('only count-like workflow fields are quantities', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run batch.yml -f limit=1000 -f concurrency=50' }), 'deny'));
test('quoted workflow field is denied', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run batch.yml --field="count=1000"' }), 'deny'));
test('npx --yes tsx batch is denied', t => assert.equal(fixture(t).run('Bash', { command: 'npx --yes tsx scripts/batch.ts 1000' }), 'deny'));
test('workflow numeric default is used when field is omitted', t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, '.github/workflows/batch.yml'), 'on:\n  workflow_dispatch:\n    inputs:\n      count:\n        default: 1000\nenv:\n  OPENAI_API_KEY: x'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml' }), 'deny'); });
test('explicit count overrides workflow default', t => { const f = fixture(t); fs.writeFileSync(path.join(f.cwd, '.github/workflows/batch.yml'), 'on:\n  workflow_dispatch:\n    inputs:\n      count:\n        default: 1000\nenv:\n  OPENAI_API_KEY: x'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f count=5' }), undefined); });
test('concurrency alone is not a quantity', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run batch.yml -f concurrency=50' }), undefined));
test('old estimate does not authorize latest message', t => { const f = fixture(t); f.say('[COST-ESTIMATE: 1件 $0.01(3件実測)×1000件=$10 / 上限$20]'); fs.appendFileSync(path.join(f.cwd, 'transcript.jsonl'), JSON.stringify({ type: 'assistant', message: { content: 'New plan' } })); assert.equal(f.run('Bash', { command: 'node scripts/batch.ts 1000' }), 'deny'); });
test('off bypasses', t => assert.equal(fixture(t).run('Edit', edit, { APP_LLM_COST_GATE: 'off' }), undefined));
test('malformed input fails open', () => { const r = spawnSync(process.execPath, [hook], { input: '{oops', encoding: 'utf8' }); assert.equal(r.status, 0); assert.equal(r.stdout, ''); });
test('unreadable workflow segment is skipped', t => assert.equal(fixture(t).run('Bash', { command: 'gh workflow run absent.yml -f count=1000' }), undefined));
test('5-sample estimate passes', t => { const f = fixture(t); f.say('[COST-ESTIMATE: 1件 $0.017(5件実測)×246件=$4.182 / 上限$5]'); assert.equal(f.run('Bash', { command: 'gh workflow run batch.yml -f limit=246' }), undefined); });

// --- scanDiffForClaudeApi（Codex / cheap-code が書いたコードの検査） ---
function diffWith(file, addedLines) {
  return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1,${addedLines.length} @@\n${addedLines.map(line => `+${line}`).join('\n')}\n`;
}
test('scanDiffForClaudeApi: 追加行の SDK import を検出', () => {
  const violations = scanDiffForClaudeApi(diffWith('app.ts', ['import Anthropic from "@anthropic-ai/sdk"']));
  assert.deepEqual(violations, [{ file: 'app.ts', line: 'import Anthropic from "@anthropic-ai/sdk"' }]);
});
test('scanDiffForClaudeApi: 削除行だけなら検出しない', () => {
  const diff = 'diff --git a/app.ts b/app.ts\n--- a/app.ts\n+++ b/app.ts\n@@ -1 +1 @@\n-import Anthropic from "@anthropic-ai/sdk"\n';
  assert.deepEqual(scanDiffForClaudeApi(diff), []);
});
test('scanDiffForClaudeApi: claude モデル既定値の追加を検出', () => {
  const violations = scanDiffForClaudeApi(diffWith('app.ts', ['const model = process.env.M ?? "claude-haiku-5-5"']));
  assert.equal(violations.length, 1);
  assert.match(violations[0].line, /claude-haiku-5-5/);
});
test('scanDiffForClaudeApi: 3社挙げた理由行があれば除外', () => {
  const violations = scanDiffForClaudeApi(diffWith('app.ts', ['// LLM-PROVIDER-REASON: Gemini 一致1/3, Perplexity 一致2/5, Grok 一致1/5 で品質不足', 'import Anthropic from "@anthropic-ai/sdk"']));
  assert.deepEqual(violations, []);
});
test('scanDiffForClaudeApi: foo.test.ts と README.md は除外', () => {
  const violations = scanDiffForClaudeApi(diffWith('foo.test.ts', ['import Anthropic from "@anthropic-ai/sdk"']) + '\n' + diffWith('README.md', ['api.anthropic.com を使う']));
  assert.deepEqual(violations, []);
});
