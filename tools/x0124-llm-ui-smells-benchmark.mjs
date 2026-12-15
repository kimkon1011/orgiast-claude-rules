import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'config', 'x0124-llm-ui-smells.json');
const PROMPT = path.join(ROOT, 'prompts', 'x0124-llm-ui-smells-negative.md');

export function loadBenchmarkConfig(file = CONFIG) {
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (config.models.length !== 7) throw new Error('X-0124 requires exactly seven models');
  const serialized = JSON.stringify(config.models);
  if (/anthropic|api\.anthropic|claude-/i.test(serialized)) throw new Error('Claude API/models are prohibited');
  if (config.fallback !== null) throw new Error('fallback must remain null');
  return config;
}

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
}

export function buildJobs(config = loadBenchmarkConfig(), promptTemplate = fs.readFileSync(PROMPT, 'utf8')) {
  return config.models.flatMap((model) => config.targets.map((target) => {
    const prompt = `${promptTemplate}\n\n## Brief\n${target.brief}\n`;
    return {
      id: `${model.id}--${target.id}`,
      model: model.id,
      provider: model.provider,
      transport: model.transport,
      target: target.id,
      prompt,
      promptHash: `${hash(prompt)}:${hash(promptTemplate)}`,
      output: `generated/${model.id}/${target.id}.html`,
    };
  }));
}

const CHECKS = [
  ['nested-cards', /class=["'][^"']*card[^"']*["'][^>]*>[\s\S]{0,800}class=["'][^"']*card/i, 18],
  ['gradient', /(?:linear|radial|conic)-gradient\s*\(/i, 9],
  ['glassmorphism', /backdrop-filter\s*:\s*blur/i, 12],
  ['empty-marketing-copy', /\b(?:elevate|seamless|supercharge|unleash|revolutionize)\b|未来を切り拓く|可能性を広げる/i, 12],
  ['emoji', /[\u{1F300}-\u{1FAFF}]/u, 8],
  ['generic-cta', />\s*(?:お問い合わせ|いますぐ始める)\s*</i, 8],
  ['decorative-eyebrow', /(?:\b0?\d\s*\/\/|—\s*[A-Z][A-Z ]+\s*—)/, 8],
  ['fake-telemetry', /(?:live|active|processing|稼働中).{0,30}(?:pulse|dot|件|人)/i, 8],
];

export function auditHtml(html) {
  const redFlags = [];
  let penalty = 0;
  for (const [name, pattern, weight] of CHECKS) if (pattern.test(html)) {
    redFlags.push(name);
    penalty += weight;
  }
  if (!/<html[^>]+lang=["']ja["']/i.test(html)) { redFlags.push('missing-lang'); penalty += 8; }
  if (!/<(?:main|nav|header|footer)\b/i.test(html)) { redFlags.push('missing-landmarks'); penalty += 7; }
  if (!/:focus(?:-visible)?\b/i.test(html)) { redFlags.push('missing-focus-style'); penalty += 6; }
  const score = Math.max(0, 100 - penalty);
  return { pass: redFlags.length === 0, score, redFlags };
}

export function rankResults(rows) {
  const references = rows.filter(({ kind }) => kind === 'reference').sort((a, b) => b.audit.score - a.audit.score);
  const bestReference = references[0]?.audit.score ?? null;
  const byModel = new Map();
  for (const row of rows.filter(({ kind }) => kind === 'generated')) {
    const values = byModel.get(row.model) || [];
    values.push(row.audit.score);
    byModel.set(row.model, values);
  }
  const models = [...byModel].map(([model, scores]) => {
    const score = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    return { model, score, gapToBestReference: bestReference === null ? null : score - bestReference };
  }).sort((a, b) => b.score - a.score);
  return { models, references };
}

function valueAfter(args, name) {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
}

export async function runCli(args = process.argv.slice(2)) {
  const [command] = args;
  const outputDir = path.resolve(valueAfter(args, '--out') || path.join(ROOT, 'outputs', 'X-0124-llm-ui-smells'));
  if (command === 'prepare') {
    const config = loadBenchmarkConfig();
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, 'manifest.json'), `${JSON.stringify({
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      policy: { fallback: null, externalCalls: 0, prohibited: ['Claude API', 'Claude model', 'automatic Claude fallback'] },
      references: config.references,
      jobs: buildJobs(config),
    }, null, 2)}\n`);
    return;
  }
  if (command === 'score') {
    const manifest = JSON.parse(fs.readFileSync(path.join(outputDir, 'manifest.json'), 'utf8'));
    const rows = [];
    for (const job of manifest.jobs) {
      const file = path.join(outputDir, job.output);
      if (fs.existsSync(file)) rows.push({ kind: 'generated', model: job.model, target: job.target, audit: auditHtml(fs.readFileSync(file, 'utf8')) });
    }
    for (const reference of manifest.references) {
      const file = path.join(outputDir, 'references', `${reference.id}.html`);
      if (fs.existsSync(file)) rows.push({ kind: 'reference', model: null, target: reference.id, audit: auditHtml(fs.readFileSync(file, 'utf8')) });
    }
    fs.writeFileSync(path.join(outputDir, 'results.json'), `${JSON.stringify({ rows, ranking: rankResults(rows) }, null, 2)}\n`);
    return;
  }
  throw new Error('Usage: node tools/x0124-llm-ui-smells-benchmark.mjs <prepare|score> [--out DIR]');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
